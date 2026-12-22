const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { loadConfig } = require('./config');
const { PgAuthRepository } = require('./services/auth/pgRepository');
const { PgConsentRepository } = require('./services/consent/pgRepository');
const { PgCaseRepository } = require('./services/cases/pgRepository');
const { AuthService } = require('./services/auth/authService');
const { createEmailService } = require('./services/email/emailService');
const { createAuthRouter } = require('./routes/auth');
const { createProfileRouter } = require('./routes/profile');
const { createConsentRouter } = require('./routes/consent');
const { createContactRouter } = require('./routes/contact');
const { createCasesRouter } = require('./routes/cases');
const { createAskRouter } = require('./routes/ask');
const { createAIService } = require('./services/ai/aiService');
const { createProviderAdapter } = require('./services/ai/providerAdapter');
const { createEmbeddingProvider } = require('./services/ai/embeddingProvider');
const { PgAIRepository } = require('./services/ai/pgRepository');
const { PgKnowledgeRetriever } = require('./services/ai/retrievalService');
const { requestLogger } = require('./middleware/requestLogger');
const { restrictOrigins } = require('./middleware/origin');
const { notFound, errorHandler } = require('./middleware/errors');

const rootDirectory = path.resolve(__dirname, '..');

function createApp({
  authService,
  config,
  db,
  consentRepository,
  contactService,
  caseRepository,
  aiService
} = {}) {
  if (!authService) {
    throw new Error('An authentication service is required to create the app.');
  }
  if (!config || !Array.isArray(config.allowedOrigins)) {
    throw new Error('Application configuration with an explicit CORS origin list is required.');
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(requestLogger);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", 'https://en.wikipedia.org'],
        frameSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false
  }));
  app.use(cors({
    origin(origin, callback) {
      callback(null, !origin || config.allowedOrigins.includes(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type']
  }));
  app.use(restrictOrigins(config.allowedOrigins));
  app.use(express.json({ limit: '16kb' }));
  app.use(cookieParser());

  app.get('/health', async (req, res, next) => {
    try {
      if (db) {
        await db.query('SELECT 1');
      }
      res.json({ status: 'ok' });
    } catch (error) {
      next(error);
    }
  });

  app.use('/api/auth', createAuthRouter({ authService, config }));
  app.use('/api/profile', createProfileRouter({ authService }));
  app.use('/api/consent', createConsentRouter({ authService, consentRepository }));
  app.use('/api/contact', createContactRouter({ contactService }));
  app.use('/v1/cases', createCasesRouter({ authService, caseRepository }));
  app.use('/v1/ask', createAskRouter({ authService, aiService }));

  app.get('/', (req, res) => res.sendFile('index.html', { root: rootDirectory }));

  const rootPages = new Set(
    fs.readdirSync(rootDirectory).filter((name) => name.toLowerCase().endsWith('.html'))
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.length < 2 || req.path.slice(1).includes('/')) {
      return next();
    }
    let page;
    try {
      page = decodeURIComponent(req.path.slice(1));
    } catch (error) {
      return next(error);
    }
    if (!rootPages.has(page)) {
      return next();
    }
    return res.sendFile(page, { root: rootDirectory });
  });

  app.use(express.static(path.join(rootDirectory, 'public'), {
    dotfiles: 'deny',
    index: false,
    maxAge: config.nodeEnv === 'production' ? '1h' : 0
  }));
  app.use('/index images', express.static(path.join(rootDirectory, 'index images'), {
    dotfiles: 'deny',
    index: false
  }));

  const rootAssets = new Set([
    'script.js',
    'disease-app-script.js',
    'style.css',
    'styles-disease-app.css',
    'Nur. oladipupo precious.png'
  ]);
  app.use((req, res, next) => {
    if (req.method !== 'GET') {
      return next();
    }
    let asset;
    try {
      asset = path.posix.basename(decodeURIComponent(req.path));
    } catch (error) {
      return next(error);
    }
    if (!rootAssets.has(asset) || req.path !== `/${encodeURIComponent(asset)}`) {
      return next();
    }
    return res.sendFile(asset, { root: rootDirectory });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

async function start() {
  const config = loadConfig();
  const pool = require('./services/db/pool');
  await pool.query('SELECT 1');

  const repository = new PgAuthRepository(pool);
  const emailService = createEmailService(config);
  const consentRepository = new PgConsentRepository(pool);
  const caseRepository = new PgCaseRepository(pool);
  const aiRepository = new PgAIRepository(pool);
  const embeddingProvider = createEmbeddingProvider(config);
  const knowledgeRetriever = new PgKnowledgeRetriever(pool, embeddingProvider);
  const provider = createProviderAdapter(config);
  const authService = new AuthService({
    repository,
    emailService,
    config
  });
  const aiService = createAIService({
    provider,
    retriever: knowledgeRetriever,
    repository: aiRepository,
    config
  });
  const app = createApp({
    authService,
    config,
    db: pool,
    consentRepository,
    contactService: emailService,
    caseRepository,
    aiService
  });

  return app.listen(config.port, () => {
    console.log(`Unify Medic server listening on port ${config.port}.`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Server startup failed.', { message: error.message, code: error.code || 'UNKNOWN' });
    process.exitCode = 1;
  });
}

module.exports = { createApp, start };
