import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { OwnerProfile } from "../../shared/api-types";
import { api, ApiError } from "./api";
import { authClient, signOut } from "./auth";

/** Where the person using the app stands, combining the Neon Auth session and GET /api/me. */
export type OwnerState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "not-allowlisted" }
  | { status: "misconfigured" }
  | { status: "error" }
  | { status: "ready"; owner: OwnerProfile };

type OwnerContextValue = { state: OwnerState; reload: () => void };

const OwnerContext = createContext<OwnerContextValue | null>(null);

export function OwnerProvider({ children }: { children: ReactNode }) {
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  const [state, setState] = useState<OwnerState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (session.isPending) return setState({ status: "loading" });
    if (!userId) return setState({ status: "signed-out" });

    let cancelled = false;
    setState({ status: "loading" });
    api<OwnerProfile>("/me")
      .then((owner) => !cancelled && setState({ status: "ready", owner }))
      .catch((error: unknown) => {
        if (cancelled) return;
        if (!(error instanceof ApiError)) return setState({ status: "error" });
        // The server no longer accepts this session's token: drop the stale
        // session, which sends the person back to sign-in with a clean slate.
        if (error.status === 401) {
          setState({ status: "signed-out" });
          void signOut().catch(() => {});
          return;
        }
        if (error.code === "not_allowlisted") return setState({ status: "not-allowlisted" });
        if (error.code === "instance_misconfigured") return setState({ status: "misconfigured" });
        setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [session.isPending, userId, attempt]);

  return <OwnerContext.Provider value={{ state, reload }}>{children}</OwnerContext.Provider>;
}

export function useOwner(): OwnerContextValue {
  const value = useContext(OwnerContext);
  if (!value) throw new Error("useOwner must be used inside <OwnerProvider>");
  return value;
}
