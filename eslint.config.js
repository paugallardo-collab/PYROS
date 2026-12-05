import js from '@eslint/js';
import ts from 'typescript-eslint';
export default [
  { ignores: ['dist/**', 'node_modules/**', 'test-results/**', 'evidencias/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { languageOptions: { globals: Object.fromEntries(
    ['console','process','URL','fetch','setTimeout','clearTimeout','Buffer','performance','structuredClone','document','window','Worker','MessageChannel','self','postMessage','requestAnimationFrame','cancelAnimationFrame','navigator','location','indexedDB','DOMException','HTMLElement','HTMLCanvasElement','Image','ResizeObserver','TextEncoder','TextDecoder','structuredClone','AbortController'].map(key => [key, 'readonly'])
  ) } },
  { files: ['**/*.{ts,tsx}'], rules: { 'no-undef': 'off', '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_', ignoreRestSiblings: true }] } }
];
