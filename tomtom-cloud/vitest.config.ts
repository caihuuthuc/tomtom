// Test chạy trong Worker giả lập (workerd) với D1 và R2 trên máy, không đụng dữ liệu thật.
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.toml" },
      miniflare: { bindings: { DEV_SKIP_ACCESS: "1", DEVICE_TOKEN: "test-device-token-123" } },
    }),
  ],
});
