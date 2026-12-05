import type { Bindings } from "../env";

export const RESEND_REGIONS = ["us-east-1", "eu-west-1", "sa-east-1", "ap-northeast-1"] as const;

export class SettingsMissing extends Error {
  constructor(readonly settings: string[]) {
    super("instance_misconfigured");
    this.name = "SettingsMissing";
  }
}

export type ResendSettings = { apiKey: string; region: string };

/** The Resend settings Sending needs, or the names of the ones that are missing or invalid. */
export function resendSettings(env: Bindings): ResendSettings | { missing: string[] } {
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const region = env.RESEND_REGION?.trim() || "us-east-1";
  const missing = [
    apiKey ? null : "RESEND_API_KEY",
    (RESEND_REGIONS as readonly string[]).includes(region) ? null : "RESEND_REGION",
  ].filter((name): name is string => name !== null);
  if (missing.length > 0) return { missing };
  return { apiKey, region };
}
