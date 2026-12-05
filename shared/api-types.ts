import type { Language } from "./language";

/** Shapes shared by the Worker's /api and the app. */

export type Preferences = {
  /** The Owner's chosen UI language, or null before they choose one. */
  language: Language | null;
};

/** The signed-in Owner as GET /api/me returns them: identity plus preferences. */
export type OwnerProfile = {
  id: string;
  email: string;
  preferences: Preferences;
};

export type UpdatePreferencesRequest = { language: Language };

/** A Cloudflare zone the Instance's token can see. */
export type ZoneSummary = {
  id: string;
  name: string;
  /** True when this zone is already a Domain. */
  added: boolean;
};

export type ZoneListResponse = { zones: ZoneSummary[] };

export type ReceivingStatus = "not_set_up" | "active" | "needs_attention";

/** Sending stays "not set up" until Sending setup exists. */
export type DomainSummary = {
  id: string;
  name: string;
  zoneId: string;
  sendingRequested: boolean;
  rejectUnmatched: boolean;
  sending: { status: "not_set_up" };
  receiving: { status: ReceivingStatus };
};

/** A Domain plus what Mail Router itself created, as removal later relies on it. */
export type DomainDetail = DomainSummary & {
  created: {
    emailRouting: boolean;
    catchAll: boolean;
    catchAllReplaced: boolean;
    dmarcRecordId: string | null;
  };
};

export type CreateDomainRequest = { zoneId: string; sending: boolean };

export type DomainListResponse = { domains: DomainSummary[] };

export type SetupAction = "create" | "keep" | "change" | "delete";

/** A DNS record the plan will create, keep, edit or delete. */
export type PlanRecord = { type: string; name: string; content: string };

/** One step of a Domain setup plan. `kind` is what the UI translates. */
export type SetupChange = {
  id: string;
  kind: "email_routing" | "catch_all" | "dns" | "dmarc";
  action: SetupAction;
  requiresConfirmation: boolean;
  /** The record this step is about, when it already exists or names a target. */
  record?: PlanRecord;
  /** What an existing catch-all does today, when setup would replace it. */
  catchAll?: { type: string; value: string[] };
};

export type SetupPlan = { changes: SetupChange[] };

/** Stable error codes the /api returns in `{ error }`. */
export type ApiErrorCode =
  | "unauthorized"
  | "not_allowlisted"
  | "instance_misconfigured"
  | "invalid_request"
  | "not_found"
  | "not_a_zone"
  | "domain_exists"
  | "provider_error"
  | "confirmation_required";

/** `instance_misconfigured` names the settings the Owner still has to set. */
export type MisconfiguredResponse = {
  error: "instance_misconfigured";
  settings?: string[];
};
