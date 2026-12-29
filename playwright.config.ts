import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5187";
const baseUrl = new URL(baseURL);
const isLocal =
  baseUrl.hostname === "localhost" ||
  baseUrl.hostname === "127.0.0.1" ||
  baseUrl.hostname === "::1";
const isApprovedStaging =
  process.env.E2E_APPROVED_STAGING === "true" &&
  baseUrl.hostname.toLowerCase().includes("staging");

if (!isLocal && !isApprovedStaging) {
  throw new Error(
    "Remote Playwright targets must use an explicitly approved staging hostname; production testing is prohibited.",
  );
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: isLocal
    ? {
        command: "npm run dev -- --host 127.0.0.1 --port 5187 --strictPort",
        url: baseURL,
        reuseExistingServer: false,
        env: {
          VITE_SUPABASE_URL: "http://127.0.0.1:54321",
          VITE_SUPABASE_ANON_KEY: "local-playwright-anon-key",
        },
      }
    : undefined,
});
