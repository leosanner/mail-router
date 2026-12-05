/**
 * The Docker test database (docker-compose.yml, or the CI service containers).
 * The Worker reaches it through the local Neon HTTP proxy: the connection
 * string's `db.localtest.me` host names the proxy endpoint, and the driver's
 * fetch endpoint is pointed at the proxy's port (see setup.ts).
 */
export const TEST_DATABASE_URL = "postgres://postgres:postgres@db.localtest.me:5432/main";
export const TEST_NEON_PROXY_SQL_URL = "http://localhost:4444/sql";
