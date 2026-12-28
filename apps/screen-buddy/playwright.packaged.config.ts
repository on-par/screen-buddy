import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// The built .app, not out/. Its own config, because it needs a package first and always shows windows.
export default defineConfig(base, { testMatch: 'packaged.smoke.ts' })
