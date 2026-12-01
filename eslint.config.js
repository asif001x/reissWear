import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';

// One flat config for the whole monorepo; each workspace's `npm run lint` resolves to it.
export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', 'backend/uploads/**'],
  },

  js.configs.recommended,

  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
    },
  },

  // Node: backend, root and tool config files.
  {
    files: ['backend/**/*.js', '*.config.js', '**/vite.config.js', '**/vitest.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['backend/src/**/*.js'],
    rules: { 'no-console': 'error' }, // use the pino logger
  },

  // Shared package: must run in both Node and the browser.
  {
    files: ['packages/shared/**/*.js'],
    languageOptions: { globals: globals['shared-node-browser'] },
  },

  // React SPA.
  {
    files: ['frontend/src/**/*.{js,jsx}'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Core no-unused-vars does not see JSX usage; PascalCase identifiers are components.
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' }],
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['frontend/src/**/*.test.{js,jsx}', 'frontend/src/test/**'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },

  // Must be last: turns off stylistic rules that conflict with Prettier.
  prettier,
];
