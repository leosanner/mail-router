import { Hono } from "hono";
import { accessGate, type GateEnv } from "./access-gate";

export const app = new Hono<GateEnv>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

app.use("*", accessGate);

app.get("/me", (c) => c.json(c.get("owner")));

app.notFound((c) => c.json({ error: "not_found" }, 404));

export default app satisfies ExportedHandler<Env>;
