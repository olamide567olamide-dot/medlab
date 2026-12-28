const test = require('node:test');
const assert = require('node:assert/strict');
const dotenv = require('dotenv');
const {
  AIProviderError,
  GroqProvider,
  createProviderAdapter
} = require('../src/services/ai/providerAdapter');
const { createEmbeddingProvider } = require('../src/services/ai/embeddingProvider');

dotenv.config = () => ({ parsed: {} });
const { loadAIConfig } = require('../src/config');

const requestInput = {
  model: 'openai/gpt-oss-120b',
  systemPrompt: 'Clinical system prompt.',
  userPrompt: '{"question":"synthetic test question"}'
};
const testApiKey = 'test-groq-key';

function jsonResponse(status, payload, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] || null;
      }
    },
    async json() {
      return payload;
    }
  };
}

function withAIEnvironment(values, action) {
  const names = [
    'AI_PROVIDER',
    'AI_MODEL',
    'AI_API_KEY',
    'AI_BASE_URL',
    'AI_TIMEOUT_MS',
    'AI_MAX_RETRIES',
    'AI_EMBEDDING_MODEL',
    'AI_EMBEDDING_DIMENSIONS',
    'GROQ_API_KEY',
    'GROQ_MODEL',
    'GROQ_BASE_URL'
  ];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  try {
    names.forEach((name) => { delete process.env[name]; });
    Object.entries(values).forEach(([name, value]) => {
      if (value !== undefined) process.env[name] = value;
    });
    return action();
  } finally {
    names.forEach((name) => {
      if (previous.get(name) === undefined) delete process.env[name];
      else process.env[name] = previous.get(name);
    });
  }
}

test('Groq config requires a key and defaults the model and base URL', () => {
  withAIEnvironment({ AI_PROVIDER: 'groq' }, () => {
    assert.throws(() => loadAIConfig('production'), /GROQ_API_KEY is required/);
  });

  const config = withAIEnvironment({
    AI_PROVIDER: 'groq',
    GROQ_API_KEY: testApiKey
  }, () => loadAIConfig('production'));
  assert.equal(config.aiModel, 'openai/gpt-oss-120b');
  assert.equal(config.groqBaseUrl, 'https://api.groq.com/openai/v1');
  assert.equal(config.aiEmbeddingModel, 'local-hash-1536-v1');
});

test('Groq provider sends the shared structured request and returns the expected shape', async () => {
  let request;
  const provider = createProviderAdapter({
    aiProvider: 'groq',
    groqApiKey: testApiKey,
    groqBaseUrl: 'https://api.groq.com/openai/v1'
  }, {
    fetchImpl: async (url, options) => {
      request = { url, options };
      return jsonResponse(200, {
        model: 'openai/gpt-oss-120b',
        choices: [{ message: { content: '{"summary":"synthetic"}' } }]
      });
    }
  });

  const result = await provider.generate(requestInput);
  const body = JSON.parse(request.options.body);
  assert.equal(request.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, `Bearer ${testApiKey}`);
  assert.deepEqual(body.messages, [
    { role: 'system', content: requestInput.systemPrompt },
    { role: 'user', content: requestInput.userPrompt }
  ]);
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.equal(body.temperature, 0.2);
  assert.deepEqual(result, {
    content: '{"summary":"synthetic"}',
    modelName: requestInput.model,
    modelVersion: 'openai/gpt-oss-120b'
  });
});

test('Groq provider safely rejects a malformed JSON response', async () => {
  const provider = new GroqProvider({
    apiKey: testApiKey,
    fetchImpl: async () => jsonResponse(200, null)
  });

  await assert.rejects(
    provider.generate(requestInput),
    (error) => error instanceof AIProviderError
      && /Groq returned an invalid response/.test(error.message)
  );
});

test('Groq 401 response gives a safe credential error without retrying', async () => {
  let calls = 0;
  const provider = new GroqProvider({
    apiKey: testApiKey,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse(401, { error: { message: testApiKey } });
    }
  });

  await assert.rejects(
    provider.generate(requestInput),
    (error) => error instanceof AIProviderError
      && /GROQ_API_KEY/.test(error.message)
      && !error.message.includes(testApiKey)
  );
  assert.equal(calls, 1);
});

test('Groq 429 response honors Retry-After and retries only once', async () => {
  let calls = 0;
  const waits = [];
  const provider = new GroqProvider({
    apiKey: testApiKey,
    sleepImpl: async (milliseconds) => waits.push(milliseconds),
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return jsonResponse(429, {}, { 'retry-after': '2' });
      return jsonResponse(200, {
        choices: [{ message: { content: '{"summary":"synthetic"}' } }]
      });
    }
  });

  await provider.generate(requestInput);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [2000]);

  calls = 0;
  const limitedProvider = new GroqProvider({
    apiKey: testApiKey,
    sleepImpl: async () => {},
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse(429, {});
    }
  });
  await assert.rejects(limitedProvider.generate(requestInput), /Groq is rate-limited/);
  assert.equal(calls, 2);
});

test('Groq provider aborts requests at its configured timeout', async () => {
  const provider = new GroqProvider({
    apiKey: testApiKey,
    timeoutMs: 5,
    fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    })
  });

  await assert.rejects(provider.generate(requestInput), /Groq request timed out/);
});

test('Groq retrieval uses the existing local hash embeddings without network access', async () => {
  const provider = createEmbeddingProvider({
    aiProvider: 'groq',
    aiEmbeddingModel: 'local-hash-1536-v1',
    aiEmbeddingDimensions: 8
  });
  const vector = await provider.embed('synthetic retrieval text');

  assert.equal(vector.length, 8);
  assert.match(provider.identifier, /^groq-local-hash:local-hash-1536-v1:8$/);
});
