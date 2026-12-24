import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.jsonc",
      },
      miniflare: {
        bindings: {
          RECONNECT_GRACE_MS: "200",
        },
      },
    }),
  ],
  test: {
    isolate: false,
    maxWorkers: 1,
  },
});
