import { neonConfig } from "@neondatabase/serverless";
import { TEST_NEON_PROXY_SQL_URL } from "./database";

// The only change tests make to the production driver: send its HTTP queries
// to the local Neon proxy instead of https://<host>/sql.
neonConfig.fetchEndpoint = (host) => (host === "db.localtest.me" ? TEST_NEON_PROXY_SQL_URL : `https://${host}/sql`);
