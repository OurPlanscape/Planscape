import { defineConfig, devices } from '@playwright/test';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const baseURL = process.env['E2E_BASE_URL'] || 'http://localhost:4200';
const authState = { storageState: 'e2e/.auth/user.json' };


/** 
 *  This config defines a few collections of tests:
 *  "public" -- quick tests that don't require any authentication
 *  "authenticated" -- tests that require authentication
 *  "long-tests" -- tests that require a planning area


  Syntax reminder: to review which tests fit in what project, you can use the following
  npx playwright test --list # list everything
  npx playwright test --list --project=authenticated --project=public
  npx playwright test --list --project=scenarios
  
  # filtered by tag
  E2E_SUITE=quick npx playwright test --list --project=authenticated --project=public 

*/


export default defineConfig({
  globalSetup: './e2e/global.setup.ts',
  globalTeardown: './e2e/global.teardown.ts',
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 1 : undefined,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'e2e-report', open: 'never' }],
    ...(process.env['CI']
      ? [['json', { outputFile: 'e2e-results.json' }] as const]
      : []),
  ],
  outputDir: 'e2e-results',

  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    // macOS headless Chrome lacks software WebGL rendering (needed for MapLibre/TerraDraw).
    // Linux (CI) gets it for free via Mesa/EGL, so these flags are a no-op there.
    launchOptions: {
      args: process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=swiftshader'] : [],
    },
  },

  projects: [
    {
      name: 'auth-setup',
      testMatch: /auth\.setup\.ts/,
      teardown: 'cleanup',
    },
    {
      name: 'authenticated',
      testDir: './e2e/specs',
      testIgnore: [/\/public\//, /cleanup\.spec\.ts/, /\/scenario\//], dependencies: ['auth-setup'],
      use: {
        storageState: 'e2e/.auth/user.json',
      },
    },
    {
      name: 'plan-setup',
      testMatch: /plan\.setup\.ts/,
      dependencies: ['auth-setup'],
      teardown: 'plan-teardown',
      timeout: 300_000,
      use: {
        storageState: 'e2e/.auth/user.json',
      },
    },
    {
      name: 'scenarios',
      testMatch: /\/scenario\/.*\.spec\.ts/,
      dependencies: ['auth-setup', 'plan-setup'],
      teardown: 'scenarios-teardown',
      timeout: 300_000,
      use: {
        storageState: 'e2e/.auth/user.json',
      },
    },
{
      name: 'scenarios-teardown',
      testMatch: /scenario\.teardown\.ts/,
      use: {
        storageState: 'e2e/.auth/user.json',
      },
    },
    {
      name: 'plan-teardown',
      testMatch: /plan\.teardown\.ts/,
      use: {
        storageState: 'e2e/.auth/user.json',
      },
    },
    {
      name: 'public',
      testDir: './e2e/specs/public',
    },

    {
      name: 'cleanup',
      testMatch: /cleanup\.spec\.ts/,
      use: { storageState: 'e2e/.auth/user.json' },
    },

  ],

  webServer: process.env['E2E_BASE_URL']
    ? undefined
    : {
      command: 'npx ng serve',
      url: 'http://localhost:4200',
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
    },
});
