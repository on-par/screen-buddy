import { defineConfig } from 'vitest/config'
import { dictionaryAlias } from './dictionary-alias'

export default defineConfig({
  resolve: { alias: dictionaryAlias },
  test: {
    include: ['src/**/*.spec.ts'],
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
        'src/main/spelling-main.ts',
        'src/main/media/fake-audio.ts',
        'src/preload/**',
        'src/renderer/**',
      ],
      thresholds: { lines: 80 },
    },
  },
})
