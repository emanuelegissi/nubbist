import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: 'src/main.ts',
      name: 'Table',
      formats: ['iife'],
      fileName: () => 'table.js',
      cssFileName: 'table',
    },
  },
})
