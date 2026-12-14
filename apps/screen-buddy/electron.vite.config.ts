import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  // Sandboxed preloads must be single CommonJS files.
  preload: {
    build: {
      isolatedEntries: true,
      externalizeDeps: false,
      rolldownOptions: {
        input: {
          control: resolve(import.meta.dirname, 'src/preload/control.ts'),
          output: resolve(import.meta.dirname, 'src/preload/output.ts'),
          audio: resolve(import.meta.dirname, 'src/preload/audio.ts'),
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react()],
    build: {
      rolldownOptions: {
        input: {
          control: resolve(import.meta.dirname, 'src/renderer/control/index.html'),
          output: resolve(import.meta.dirname, 'src/renderer/output/index.html'),
          audio: resolve(import.meta.dirname, 'src/renderer/audio/index.html'),
        },
      },
    },
  },
})
