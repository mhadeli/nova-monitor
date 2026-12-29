import { defineConfig, devices } from '@playwright/test';

// Tests run on the real build, in the Chrome that is already on Macs and GitHub's runners.
export default defineConfig({
	testDir: 'e2e',
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	use: { baseURL: 'http://localhost:4174', channel: 'chrome', timezoneId: 'America/Los_Angeles' },
	projects: [
		{ name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
		{ name: 'phone', use: { ...devices['Pixel 7'] } }
	],
	webServer: { command: 'npm run build && npm run preview -- --port 4174 --strictPort', port: 4174 }
});
