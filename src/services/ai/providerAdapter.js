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
  throw new Error('The configured AI provider is not supported.');
}

module.exports = {
  AIProviderError,
  MockAIProvider,
  OpenAICompatibleProvider,
  createProviderAdapter
};
