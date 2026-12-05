# Google sign-in through Neon Auth, gated by an Allowlist

Owners sign in with Google only, through Neon Auth (Managed Better Auth). Neon Auth cannot be closed to new sign-ups, so anyone with a Google account can create an identity there; access is decided by Mail Router itself, which accepts a request only when the verified email on the token is on the Allowlist (a Worker environment variable for now, a table once there is more than one Owner). Sign-up being "open" at the identity layer is deliberate, not a hole: the API, not the identity provider, is the gate.
