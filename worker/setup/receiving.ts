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
}): SetupChange[] {
  const routingReady = input.routing.enabled && input.routing.status === "ready";
  const catchAllReady =
    input.catchAll?.enabled === true &&
    input.catchAll.actions.some((action) => action.type === "worker" && action.value.includes(input.workerName));

  return [
    {
      id: "email-routing",
      kind: "email_routing",
      action: routingReady ? "keep" : "create",
      requiresConfirmation: false,
    },
    {
      id: "catch-all",
      kind: "catch_all",
      action: catchAllReady ? "keep" : "create",
      requiresConfirmation: false,
    },
  ];
}
