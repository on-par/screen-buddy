import { configDefaults, defineConfig } from 'vitest/config'
import { dictionaryAlias } from './dictionary-alias'

export default defineConfig({
  resolve: { alias: dictionaryAlias },
  test: {
    include: ['src/**/*.spec.ts'],
    // Stryker runs several copies at once, and the MCP tests all need port 7412: a clash would count as a caught mutant.
    exclude: [...configDefaults.exclude, ...(process.env['STRYKER_MUTATOR_WORKER'] === undefined ? [] : ['src/main/mcp*.spec.ts'])],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // Electron-bound code cannot load under Vitest; the Playwright smoke test (e2e stage) covers it.
      exclude: [
        'src/**/*.spec.ts',
        'src/main/fake-displays.ts',
        'src/main/index.ts',
        'src/main/electron-displays.ts',
        'src/main/output-window.ts',
        'src/main/pages.ts',
        'src/main/media/media-main.ts',
        'src/main/assistant/assistant-main.ts',
        'src/main/spelling-main.ts',
        'src/main/media/fake-audio.ts',
        'src/preload/**',
        'src/renderer/**',
      ],
      thresholds: { lines: 80 },
    },
  },
})
