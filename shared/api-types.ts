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

/** Stable error codes the /api returns in `{ error }`. */
export type ApiErrorCode =
  | "unauthorized"
  | "not_allowlisted"
  | "instance_misconfigured"
  | "invalid_request"
  | "not_found";
