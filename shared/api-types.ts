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

/** Sending and Receiving before Domain setup exists. Later tickets widen `status`. */
export type DomainSummary = {
  id: string;
  name: string;
  zoneId: string;
  sendingRequested: boolean;
  rejectUnmatched: boolean;
  sending: { status: "not_set_up" };
  receiving: { status: "not_set_up" };
};

export type CreateDomainRequest = { zoneId: string; sending: boolean };

export type DomainListResponse = { domains: DomainSummary[] };

/** Stable error codes the /api returns in `{ error }`. */
export type ApiErrorCode =
  | "unauthorized"
  | "not_allowlisted"
  | "instance_misconfigured"
  | "invalid_request"
  | "not_found"
  | "not_a_zone"
  | "domain_exists"
  | "provider_error";

/** `instance_misconfigured` names the settings the Owner still has to set. */
export type MisconfiguredResponse = {
  error: "instance_misconfigured";
  settings?: string[];
};
