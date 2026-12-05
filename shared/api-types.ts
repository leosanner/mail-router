/** Shapes shared by the Worker's /api and the app. */

export type MeResponse = {
  id: string;
  email: string;
};

/** Stable error codes the /api returns in `{ error }`. */
export type ApiErrorCode = "unauthorized" | "not_allowlisted" | "instance_misconfigured" | "not_found";
