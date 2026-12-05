import { execFileSync } from "node:child_process";

/** Applies the migrations to the Docker test database with drizzle-kit, as an Owner would to Neon. */
export default function applyMigrations() {
  const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/main";
  try {
    execFileSync("npx", ["drizzle-kit", "migrate"], {
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "pipe",
    });
  } catch (error) {
    const output = (error as { stdout?: Buffer; stderr?: Buffer }).stdout?.toString() ?? "";
    throw new Error(
      `Could not apply migrations to the test database at ${databaseUrl}. ` +
        `Is it running? Start it with: docker compose up -d --wait\n${output}`,
    );
  }
}
