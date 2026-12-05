import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          NEON_AUTH_BASE_URL: "https://auth.example.com/neondb/auth",
          ALLOWED_EMAILS: "owner@example.com, second@example.com",
        },
      },
    }),
  ],
});
