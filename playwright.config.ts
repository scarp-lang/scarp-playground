import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173/scarp-playground/';
const sharedBrowserTests = [
  '**/compatibility.spec.ts',
  '**/compiler-v007-alpha1.spec.ts',
  '**/compiler-v007-alpha2.spec.ts',
  '**/compiler-v007-alpha5.spec.ts',
  '**/compiler-v008-alpha2.spec.ts',
  '**/browser-run-details.spec.ts',
  '**/bigint-capacity.spec.ts',
  '**/resource-limits.spec.ts',
];

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Keep the comprehensive suite on Chromium. The other browser engines
    // run a small shared suite against the exact same real Rust/WASM build.
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testMatch: sharedBrowserTests,
      use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: sharedBrowserTests,
      use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
