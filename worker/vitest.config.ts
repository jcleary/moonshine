import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig, mergeConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrationsPath = path.join(import.meta.dirname, "migrations");
  const migrations = await readD1Migrations(migrationsPath);

  return mergeConfig(
    defineConfig({ test: {} }),
    defineConfig({
      plugins: [
        cloudflareTest({
          wrangler: { configPath: "./wrangler.toml" },
          miniflare: {
            bindings: { TEST_MIGRATIONS: migrations, ADMIN_SECRET: "test-admin-secret" },
          },
        }),
      ],
      test: {
        setupFiles: ["./test/apply-migrations.ts"],
      },
    }),
  );
});
