import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type { OwnerProfile, Preferences } from "../shared/api-types";
import { isLanguage } from "../shared/language";
import { accessGate, type GateEnv } from "./access-gate";
import { createDb, type Db } from "./db/client";
import { getPreferences, saveLanguage } from "./db/preferences";

type AppEnv = GateEnv & { Variables: GateEnv["Variables"] & { db: Db } };

/** Opens the database for routes that need it; no DATABASE_URL is a misconfigured Instance. */
const database = createMiddleware<AppEnv>(async (c, next) => {
  const databaseUrl = c.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("Instance misconfigured: DATABASE_URL is not set.");
    return c.json({ error: "instance_misconfigured" }, 503);
  }
  c.set("db", createDb(databaseUrl));
  await next();
});

export const app = new Hono<AppEnv>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

app.use("*", accessGate);

app.get("/me", database, async (c) => {
  const owner = c.get("owner");
  const profile: OwnerProfile = { ...owner, preferences: await getPreferences(c.get("db"), owner.id) };
  return c.json(profile);
});

app.patch("/me/preferences", database, async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  const language = typeof body === "object" && body !== null ? (body as { language?: unknown }).language : undefined;
  if (!isLanguage(language)) return c.json({ error: "invalid_request" }, 400);

  const saved: Preferences = await saveLanguage(c.get("db"), c.get("owner").id, language);
  return c.json(saved);
});

app.notFound((c) => c.json({ error: "not_found" }, 404));

export default app satisfies ExportedHandler<Env>;
