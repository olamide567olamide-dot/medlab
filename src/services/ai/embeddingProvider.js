const { createHash } = require('node:crypto');
const { AIProviderError } = require('./providerAdapter');

function assertEmbedding(vector, dimensions) {
  if (!Array.isArray(vector) || vector.length !== dimensions
    || vector.some((value) => !Number.isFinite(value))) {
    throw new AIProviderError('The embedding provider returned an invalid vector.');
  }
  return vector;
}

function hashEmbedding(text, dimensions) {
  const vector = Array(dimensions).fill(0);
  const words = String(text || '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];
  for (const word of words) {
    const hash = createHash('sha256').update(word).digest();
    const index = hash.readUInt32BE(0) % dimensions;
    vector[index] += (hash[4] & 1) === 0 ? 1 : -1;
  }
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + (value * value), 0)) || 1;
  return vector.map((value) => value / magnitude);
}

class MockEmbeddingProvider {
  constructor({ model, dimensions, provider = 'mock' }) {
    this.model = model;
    this.dimensions = dimensions;
    this.identifier = `${provider}:${model}:${dimensions}`;
  }

  async embed(text) {
    return hashEmbedding(text, this.dimensions);
  }

  async embedMany(texts) {
    return texts.map((text) => hashEmbedding(text, this.dimensions));
  }
}

class OpenAICompatibleEmbeddingProvider {
  constructor({
    baseUrl,
    apiKey,
    model,
    dimensions,
    timeoutMs,
    maxRetries,
    provider = 'openai-compatible',
    fetchImpl = globalThis.fetch
  }) {
    if (typeof fetchImpl !== 'function') {
      throw new Error('A Fetch-compatible implementation is required for embeddings.');
    }
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.model = model;
    this.dimensions = dimensions;
    this.identifier = `${provider}:${model}:${dimensions}`;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.fetch = fetchImpl;
  }

  async embed(text) {
    const [vector] = await this.embedMany([text]);
    return vector;
  }

  async embedMany(texts) {
    if (!Array.isArray(texts) || texts.length === 0) return [];
    if (texts.length > 64 || texts.some((text) => typeof text !== 'string' || !text.trim())) {
      throw new Error('Embedding batches must contain 1 to 64 non-empty strings.');
    }
    let lastError;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
        const response = await this.fetch(`${this.baseUrl}/embeddings`, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({ model: this.model, input: texts })
        });
        if (!response.ok) {
          throw new AIProviderError('The embedding provider rejected the request.', {
            retryable: response.status === 429 || response.status >= 500
          });
        }
        const payload = await response.json();
        if (!Array.isArray(payload.data) || payload.data.length !== texts.length) {
          throw new AIProviderError('The embedding provider returned an invalid response.');
        }
        const ordered = [...payload.data].sort((left, right) => left.index - right.index);
        return ordered.map((entry) => assertEmbedding(entry.embedding, this.dimensions));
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
        ? 'The embedding provider timed out.'
        : 'The embedding provider is unavailable.'
    );
  }
}

function createEmbeddingProvider(config, options = {}) {
  if (config.aiProvider === 'mock') {
    return new MockEmbeddingProvider({
      model: config.aiEmbeddingModel,
      dimensions: config.aiEmbeddingDimensions,
      provider: config.aiProvider
    });
  }
  if (config.aiProvider === 'groq') {
    return new MockEmbeddingProvider({
      model: config.aiEmbeddingModel,
      dimensions: config.aiEmbeddingDimensions,
      provider: 'groq-local-hash'
    });
  }
  if (config.aiProvider === 'openai-compatible') {
    return new OpenAICompatibleEmbeddingProvider({
      baseUrl: config.aiBaseUrl,
      apiKey: config.aiApiKey,
      model: config.aiEmbeddingModel,
      dimensions: config.aiEmbeddingDimensions,
      timeoutMs: config.aiTimeoutMs,
      maxRetries: config.aiMaxRetries,
      provider: config.aiProvider,
      ...options
    });
  }
  throw new Error('The configured AI provider does not support embeddings.');
}

module.exports = {
  MockEmbeddingProvider,
  OpenAICompatibleEmbeddingProvider,
  createEmbeddingProvider,
  hashEmbedding
};
