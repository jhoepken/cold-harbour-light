import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.browser },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/cw/**/*.ts', 'src/game/session.ts', 'src/game/enemy.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['**/audio/**', '**/ui/**', '**/input/**', '**/canvas/**'] },
      ],
      'no-restricted-globals': ['error', 'window', 'document', 'setTimeout', 'performance'],
    },
  },
);
