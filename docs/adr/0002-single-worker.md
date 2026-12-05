# One Worker serves the app, the API and inbound mail

A single Cloudflare Worker serves the built React app as static assets, the `/api` routes (Hono), and the `email()` handler that Cloudflare Email Routing calls for inbound mail. The future MCP endpoint for Agents goes in the same Worker. We rejected a split Pages frontend + API Worker: it adds a second deploy and CORS for no benefit to a single-owner tool, and inbound mail must land in a Worker anyway.
