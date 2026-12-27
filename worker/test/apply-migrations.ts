import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Setup files run outside per-test-file storage isolation and may run more
// than once; applyD1Migrations() only applies unapplied migrations.
const testEnv = env as unknown as { DB: D1Database; TEST_MIGRATIONS: unknown };
await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS as never);
