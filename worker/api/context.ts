import { createMiddleware } from "hono/factory";
import type { GateEnv } from "../access-gate";
import { createDb, type Db } from "../db/client";

export type AppEnv = GateEnv & { Variables: GateEnv["Variables"] & { db: Db } };

/** Opens the database for routes that need it; no DATABASE_URL is a misconfigured Instance. */
export const database = createMiddleware<AppEnv>(async (c, next) => {
  const databaseUrl = c.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("Instance misconfigured: DATABASE_URL is not set.");
    return c.json({ error: "instance_misconfigured" }, 503);
  }
  c.set("db", createDb(databaseUrl));
  await next();
});
