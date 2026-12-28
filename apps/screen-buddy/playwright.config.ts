import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // Roomy limits: a busy machine makes every step slow, and a passing test never waits for them.
  timeout: 180_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  reporter: 'list',
})
