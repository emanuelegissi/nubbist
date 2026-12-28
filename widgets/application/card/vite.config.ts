import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: 'src/main.ts',
      name: 'Card',
      formats: ['iife'],
      fileName: () => 'card.js',
      cssFileName: 'card',
    },
  },
})
