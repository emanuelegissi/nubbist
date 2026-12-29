import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    strictPort: true,
    headers: { 'Content-Security-Policy': "frame-src 'none'; frame-ancestors 'none'" },
    // Preserve the browser's Host so Fastify can verify the Origin on auth POSTs.
    proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false } },
  },
})
