import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";

const neonAuthUrl = import.meta.env.VITE_NEON_AUTH_URL;

/** Whether the build was given a Neon Auth URL; without one nobody can sign in. */
export const isAuthConfigured = Boolean(neonAuthUrl);

export const authClient = createAuthClient(neonAuthUrl || "http://localhost/neon-auth-not-configured", {
  adapter: BetterAuthReactAdapter(),
});

/**
 * The short-lived Neon Auth JWT for the current session. The client caches the
 * session until the JWT expires and refreshes it after that.
 */
export async function getAccessToken(): Promise<string | null> {
  const { data } = await authClient.getSession();
  return data?.session.token ?? null;
}

export function signInWithGoogle() {
  return authClient.signIn.social({ provider: "google", callbackURL: `${window.location.origin}/` });
}

export function signOut() {
  return authClient.signOut();
}
