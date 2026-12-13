import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const app = 'apps/screen-buddy'

export default tseslint.config(
  { ignores: ['**/node_modules/', '**/out/', '**/dist/', '**/coverage/', '**/.stryker-tmp/', '**/reports/', '**/test-results/'] },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: [`${app}/tsconfig.node.json`, `${app}/tsconfig.web.json`],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  { files: [`${app}/src/renderer/**`], languageOptions: { globals: globals.browser } },
  { files: ['**/*.{js,mjs}'], extends: [tseslint.configs.disableTypeChecked], languageOptions: { globals: globals.node } },
)
