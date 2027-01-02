import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const repositoryRoot = path.resolve(import.meta.dirname, "..");
const payloadLog = path.join(repositoryRoot, "frontend", "test-results", "ai-payloads.jsonl");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: "html",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "python e2e_server.py",
      cwd: path.join(repositoryRoot, "backend"),
      url: "http://127.0.0.1:8001/health",
      reuseExistingServer: false,
      env: {
        E2E_AI_PAYLOAD_LOG: payloadLog,
      },
    },
    {
      command: "bun run dev -- --host 127.0.0.1 --port 4173",
      cwd: path.join(repositoryRoot, "frontend"),
      url: "http://127.0.0.1:4173",
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_API_URL: "http://127.0.0.1:8001",
      },
    },
  ],
});
