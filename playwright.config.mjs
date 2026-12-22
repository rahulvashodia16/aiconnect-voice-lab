import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.mjs',
  fullyParallel: true,
  workers: 4,
  use: { baseURL: 'http://127.0.0.1:4183', browserName: 'chromium' },
  webServer: {
    command: 'npx --no-install vite preview --host 127.0.0.1 --port 4183 --strictPort',
    url: 'http://127.0.0.1:4183',
  },
})
