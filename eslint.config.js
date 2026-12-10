import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import globals from 'globals'

export default [
  {
    ignores: [
      'node_modules',
      '.wrangler',
      'worker-configuration.d.ts',
      'client/dist',
      'client/.quasar',
      'e2e/.state',
      'playwright-report',
      'test-results',
    ],
  },
  js.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.worker } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    files: ['client/src/**/*.js'],
    languageOptions: { globals: { ...globals.browser, Temporal: 'readonly' } },
  },
  prettier,
]
