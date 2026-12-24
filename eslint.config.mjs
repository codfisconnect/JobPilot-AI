import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

// Lenient baseline: catch real bugs (unused vars, console.log in prod code)
// without reformatting or failing the whole legacy codebase at once.
// Tighten rule-by-rule as areas are cleaned up.
export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**', '**/dist/**', '**/build/**', 'coverage/**',
      'qa-evidence/**', 'test-data/**', 'database/**'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['backend/src/**/*.ts'],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    files: ['frontend/src/**/*.{ts,tsx,js}', 'extension/src/**/*.ts'],
    languageOptions: { globals: { ...globals.browser, ...globals.node, chrome: 'readonly' } }
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'prefer-const': 'warn',
      // Legacy codebase: surface as warnings until cleaned up area by area.
      'no-useless-escape': 'warn',
      'no-useless-assignment': 'warn',
      'preserve-caught-error': 'warn',
      '@typescript-eslint/no-require-imports': 'warn'
    }
  }
);
