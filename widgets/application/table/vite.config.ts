import { defineConfig } from 'vite'

export default defineConfig({
  resolve: { dedupe: ['react', 'react-dom'] },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    lib: {
      entry: 'src/main.tsx',
      name: 'Table',
      formats: ['iife'],
      fileName: () => 'table.js',
      cssFileName: 'table',
    },
  },
})
