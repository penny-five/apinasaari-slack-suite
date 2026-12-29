import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations("./migrations");
      return {
        config: true,
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            SLACK_BOT_TOKEN: "xoxb-test-token",
            SLACK_SIGNING_SECRET: "test-signing-secret",
            DEV_ADMIN_TOKEN: "test-admin-token",
            DRY_RUN: "true",
          },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./tests/apply-migrations.ts"],
  },
});
