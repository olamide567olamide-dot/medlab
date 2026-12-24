const js = require('@eslint/js');

module.exports = [
  {
    ignores: ['node_modules/**']
  },
  js.configs.recommended,
  {
    files: ['src/**/*.js', 'db/**/*.js', 'tests/**/*.js', 'ai/**/*.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        Buffer: 'readonly',
        console: 'readonly',
        process: 'readonly',
        require: 'readonly',
        module: 'readonly',
        __dirname: 'readonly',
        URL: 'readonly',
        AbortController: 'readonly',
        globalThis: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly'
      }
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }]
    }
  },
  {
    files: ['tests/unit/**/*.unit.js'],
    languageOptions: {
      globals: {
        describe: 'readonly',
        expect: 'readonly',
        it: 'readonly'
      }
    }
  },
  {
    files: ['vitest.config.js', 'playwright.config.js'],
    languageOptions: {
      globals: {
        require: 'readonly',
        module: 'readonly',
        process: 'readonly',
        URL: 'readonly'
      }
    }
  },
  {
    files: ['public/auth/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly',
        history: 'readonly',
        location: 'readonly',
        TextEncoder: 'readonly',
        URL: 'readonly',
        Blob: 'readonly',
        URLSearchParams: 'readonly',
        window: 'readonly'
      }
    }
  },
  {
    files: ['public/case-builder.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly',
        globalThis: 'readonly',
        localStorage: 'readonly',
        navigator: 'readonly',
        Option: 'readonly',
        window: 'readonly'
      }
    }
  },
  {
    files: ['public/reasoning.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly',
        localStorage: 'readonly',
        navigator: 'readonly',
        window: 'readonly'
      }
    }
  },
  {
    files: ['public/practice.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly',
        URLSearchParams: 'readonly',
        Map: 'readonly'
      }
    }
  },
  {
    files: ['public/tools/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly',
        globalThis: 'readonly',
        module: 'readonly',
        navigator: 'readonly',
        URL: 'readonly',
        caches: 'readonly',
        self: 'readonly'
      }
    }
  },
  {
    files: ['public/community.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly'
      }
    }
  },
  {
    files: ['public/admin.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly',
        JSON: 'readonly',
        window: 'readonly',
        encodeURIComponent: 'readonly'
      }
    }
  },
  {
    files: ['public/i18n-loader.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        fetch: 'readonly',
        localStorage: 'readonly',
        window: 'readonly',
        CustomEvent: 'readonly',
        Intl: 'readonly'
      }
    }
  },
  {
    files: ['public/site.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        document: 'readonly',
        Node: 'readonly',
        localStorage: 'readonly',
        crypto: 'readonly',
        window: 'readonly',
        fetch: 'readonly',
        navigator: 'readonly',
        URLSearchParams: 'readonly'
      }
    }
  }
];
