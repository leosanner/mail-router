import type { SetupChange } from "../../shared/api-types";
import type { CatchAllRule, EmailRoutingSettings } from "../cloudflare/client";

/** The Worker script the catch-all action names. Matches wrangler.jsonc when unset. */
export function emailWorkerName(env: { EMAIL_WORKER_NAME?: string }): string {
  return env.EMAIL_WORKER_NAME?.trim() || "mail-router";
}

/** Active only when Email Routing is ready and the catch-all delivers to this Worker. */
export function receivingStatus(input: {
  setupRan: boolean;
  routing: EmailRoutingSettings;
  catchAll: CatchAllRule | null;
  workerName: string;
}): "not_set_up" | "active" | "needs_attention" {
  if (!input.setupRan) return "not_set_up";
  const routingReady = input.routing.enabled && input.routing.status === "ready";
  const catchAllReady =
    input.catchAll?.enabled === true &&
    input.catchAll.actions.some((action) => action.type === "worker" && action.value.includes(input.workerName));
  return routingReady && catchAllReady ? "active" : "needs_attention";
}

/** The Receiving part of a Domain setup plan, from the zone's current Email Routing state. */
export function planReceiving(input: {
  routing: EmailRoutingSettings;
  catchAll: CatchAllRule | null;
  workerName: string;
  /** True once Mail Router has set this catch-all, so a later drift can be repaired. */
  catchAllOwned: boolean;
}): SetupChange[] {
  const routingReady = input.routing.enabled && input.routing.status === "ready";
  const current = input.catchAll?.actions[0];
  const catchAllReady =
    input.catchAll?.enabled === true && current?.type === "worker" && current.value.includes(input.workerName);
  const catchAllChange: SetupChange = catchAllReady
    ? { id: "catch-all", kind: "catch_all", action: "keep", requiresConfirmation: false }
    : input.catchAll
      ? {
          id: "catch-all",
          kind: "catch_all",
          action: "change",
          requiresConfirmation: !input.catchAllOwned,
          catchAll: { type: current?.type ?? "drop", value: current?.value ?? [] },
        }
      : { id: "catch-all", kind: "catch_all", action: "create", requiresConfirmation: false };

  return [
    {
      id: "email-routing",
      kind: "email_routing",
      action: routingReady ? "keep" : "create",
      requiresConfirmation: false,
    },
    catchAllChange,
  ];
}
