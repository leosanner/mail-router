import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { TEST_DATABASE_URL } from "./test/support/database";
import { NEON_AUTH_BASE_URL } from "./test/support/neon-auth-config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          NEON_AUTH_BASE_URL,
          ALLOWED_EMAILS: "owner@example.com, second@example.com",
          DATABASE_URL: TEST_DATABASE_URL,
          CLOUDFLARE_API_TOKEN: "cf-test-token",
          CLOUDFLARE_ACCOUNT_ID: "cf-test-account",
          RESEND_API_KEY: "re_test",
          RESEND_REGION: "us-east-1",
        },
      },
    }),
  ],
  test: {
    globalSetup: ["./test/support/global-setup.ts"],
    setupFiles: ["./test/support/setup.ts"],
    // One database for every file, so files must not insert the same Domain at once.
    fileParallelism: false,
    // Every query goes through the local Neon HTTP proxy (100-200 ms each on CI runners), and
    // some tests set up Domains, Addresses and Messages with dozens of them.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
