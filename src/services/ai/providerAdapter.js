class AIProviderError extends Error {
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.name = 'AIProviderError';
    this.retryable = retryable;
    this.status = 502;
    this.code = 'AI_PROVIDER_ERROR';
    this.details = { code: this.code };
  }
}

class MockAIProvider {
  constructor(model) {
    this.model = model;
  }

  async generate({ userPrompt }) {
    const input = JSON.parse(userPrompt);
    const sourceIds = input.knowledgePassages.map((passage) => passage.id);
    return {
      content: JSON.stringify({
        summary: 'Mock provider response. Configure an AI provider for model-generated decision support.',
        rankedDifferentials: [],
        redFlags: [],
        suggestedNextInvestigations: [],
        disciplineSpecificActions: [],
        uncertaintyLevel: 'high',
        whatWouldChangeAssessment: ['A configured clinical model response supported by retrieved knowledge.'],
        sourcesUsed: sourceIds.slice(0, 1)
      }),
      modelName: this.model,
      modelVersion: this.model
    };
  }
}

class OpenAICompatibleProvider {
  constructor({ baseUrl, apiKey, timeoutMs, maxRetries, fetchImpl = globalThis.fetch }) {
    if (typeof fetchImpl !== 'function') {
      throw new Error('A Fetch-compatible implementation is required for the AI provider.');
    }
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.fetch = fetchImpl;
  }

  async generate({ model, systemPrompt, userPrompt }) {
    let lastError;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
        const response = await this.fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt }
            ],
            response_format: { type: 'json_object' },
            temperature: 0.2
          })
        });
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          throw new AIProviderError('The configured AI provider rejected the request.', { retryable });
        }
        const payload = await response.json();
        const content = payload.choices?.[0]?.message?.content;
        if (typeof content !== 'string') {
          throw new AIProviderError('The configured AI provider returned an invalid response.');
        }
        return {
          content,
          modelName: model,
          modelVersion: typeof payload.model === 'string' ? payload.model : model
        };
      } catch (error) {
        const retryable = error instanceof AIProviderError
          ? error.retryable
          : error.name === 'AbortError' || error instanceof TypeError;
        lastError = error;
        if (!retryable || attempt >= this.maxRetries) break;
      } finally {
        clearTimeout(timeout);
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(200 * (2 ** attempt), 1000)));
    }
    throw new AIProviderError(
      lastError && lastError.name === 'AbortError'
        ? 'The configured AI provider timed out.'
        : 'The configured AI provider is unavailable.',
      { retryable: false }
    );
  }
}

function retryAfterMilliseconds(value) {
  const fallback = 500;
  if (typeof value !== 'string' || !value.trim()) return fallback;

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 2147483647);
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return fallback;
  return Math.min(Math.max(0, timestamp - Date.now()), 2147483647);
}

class GroqProvider {
  constructor({
    baseUrl = 'https://api.groq.com/openai/v1',
    apiKey,
    timeoutMs = 30000,
    fetchImpl = globalThis.fetch,
    sleepImpl = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
  }) {
    if (typeof fetchImpl !== 'function') {
      throw new Error('A Fetch-compatible implementation is required for the Groq provider.');
    }
    if (!apiKey || !apiKey.trim()) {
      throw new Error('GROQ_API_KEY is required when AI_PROVIDER=groq.');
    }
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
    this.sleep = sleepImpl;
  }

  async generate({ model, systemPrompt, userPrompt }) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      let retryDelay;
      try {
        const response = await this.fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt }
            ],
            response_format: { type: 'json_object' },
            temperature: 0.2
          })
        });

        if (response.status === 401) {
          throw new AIProviderError('Groq authentication failed. Check GROQ_API_KEY.');
        }
        if (response.status === 429) {
          if (attempt === 0) {
            retryDelay = retryAfterMilliseconds(response.headers?.get?.('retry-after'));
          } else {
            throw new AIProviderError('Groq is rate-limited. Please wait before trying again.', {
              retryable: true
            });
          }
        } else if (!response.ok) {
          throw new AIProviderError('Groq could not complete the request.', {
            retryable: response.status >= 500
          });
        } else {
          let payload;
          try {
            payload = await response.json();
          } catch {
            throw new AIProviderError('Groq returned an invalid response.');
          }
          const content = payload?.choices?.[0]?.message?.content;
          if (typeof content !== 'string') {
            throw new AIProviderError('Groq returned an invalid response.');
          }
          return {
            content,
            modelName: model,
            modelVersion: typeof payload.model === 'string' ? payload.model : model
          };
        }
      } catch (error) {
        if (error instanceof AIProviderError) throw error;
        if (error?.name === 'AbortError') {
          throw new AIProviderError('Groq request timed out. Please try again.');
        }
        throw new AIProviderError('Groq is unavailable right now. Please try again later.');
      } finally {
        clearTimeout(timeout);
      }

      if (retryDelay !== undefined) await this.sleep(retryDelay);
    }
    throw new AIProviderError('Groq is rate-limited. Please wait before trying again.', {
      retryable: true
    });
  }
}

function createProviderAdapter(config, options = {}) {
  if (config.aiProvider === 'mock') return new MockAIProvider(config.aiModel);
  if (config.aiProvider === 'openai-compatible') {
    return new OpenAICompatibleProvider({
      baseUrl: config.aiBaseUrl,
      apiKey: config.aiApiKey,
      timeoutMs: config.aiTimeoutMs,
      maxRetries: config.aiMaxRetries,
      ...options
    });
  }
  if (config.aiProvider === 'groq') {
    return new GroqProvider({
      baseUrl: config.groqBaseUrl,
      apiKey: config.groqApiKey,
      timeoutMs: 30000,
      ...options
    });
  }
  throw new Error('The configured AI provider is not supported.');
}

module.exports = {
  AIProviderError,
  MockAIProvider,
  OpenAICompatibleProvider,
  GroqProvider,
  createProviderAdapter
};
