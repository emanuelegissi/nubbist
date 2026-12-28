import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  use: { baseURL: 'http://127.0.0.1:3000', locale: 'en-US' },
  webServer: {
    command: 'npm start -- --memory',
    url: 'http://127.0.0.1:3000/api/health',
  },
})
