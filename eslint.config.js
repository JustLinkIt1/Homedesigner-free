// Flat ESLint config: pragmatic rules for an existing codebase — catch real
// bugs (hooks misuse, unused code, sloppy equality) without fighting style.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    // `.claude/**` holds agent git worktrees — full nested checkouts, each with
    // its own tsconfig.json. Linting into one makes typescript-eslint see two
    // candidate project roots and fail to parse *every* file with
    // "No tsconfigRootDir was set". They are someone else's checkout, not this
    // project's source.
    //
    // `**/.wrangler/**` is the same problem from a different direction: running
    // `wrangler dev` leaves generated bundle shims under the Worker directory,
    // and they trip no-unused-vars. It is already gitignored, so the only
    // person who ever saw the failure was whoever had just run the dev server.
    ignores: [
      'dist/**', 'workers/chatgpt/dist/**', 'workers/chatgpt/*.mjs', 'site-dist/**', 'android/**', 'ios/**', 'native/**', 'node_modules/**', '.claude/**',
      '**/.wrangler/**',
      'tools/**', 'scripts/**', 'workers/*/scripts/**', 'tests/**', '*.config.*',
      // Injected into the simulator's Safari by the App Store screenshot workflow.
      '.github/ios-shots/**',
      // Third-party three.js copied in for the landing page's 3D house.
      'site/assets/vendor/**',
    ],
  },
  {
    // Landing-page scripts run in the browser as plain ES modules.
    files: ['site/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: Object.fromEntries(['window', 'document', 'console', 'matchMedia', 'devicePixelRatio', 'innerHeight',
        'addEventListener', 'getComputedStyle', 'requestAnimationFrame', 'IntersectionObserver', 'ResizeObserver', 'URL'].map((g) => [g, 'readonly'])),
    },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // The Worker is plain TypeScript with no React. It only needs the `^_`
    // convention, which the base recommended config does not carry.
    files: ['workers/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // React-Compiler-era strictness disabled: react-three-fiber's core idiom
      // is mutating three.js objects (camera/materials) inside useFrame, and
      // this codebase intentionally seeds state from effects in a few places.
      // The classic rules-of-hooks + exhaustive-deps stay on.
      'react-hooks/immutability': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/purity': 'off',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'smart'],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // The three.js/r3f layer leans on `any` for renderer internals.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
);
