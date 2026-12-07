import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plain from "./fixtures/plain.eml?raw";
import { addAddress, addDomains, json, resetBucket, resetDatabase } from "./support/api";
import { email } from "./support/emails";
import { resetFakeCloudflare } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { deliver } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Detail = { authentication: { spf: string | null; dkim: string | null; dmarc: string | null } };

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  await resetDatabase();
  await resetBucket();
});

afterEach(() => vi.restoreAllMocks());

async function authenticationOf(raw: string, to = "contact@example.com") {
  const delivery = await deliver(raw, { to });
  expect(delivery).toMatchObject({ rejected: null, threw: null });
  const view = to.startsWith("contact@") ? "" : "?view=unmatched";
  const listed = await json<{ messages: { id: string }[] }>(`/messages${view}`);
  expect(listed.messages).toHaveLength(1);
  return (await json<Detail>(`/messages/${listed.messages[0]!.id}`)).authentication;
}

const unavailable = { spf: null, dkim: null, dmarc: null };

describe("Authentication results", () => {
  beforeEach(async () => {
    const domains = await addDomains("example.com");
    await addAddress(domains["example.com"]!, "contact");
  });

  it("records the verdicts Cloudflare added", async () => {
    expect(await authenticationOf(plain)).toEqual({ spf: "pass", dkim: "pass", dmarc: "pass" });
  });

  it("records failing verdicts and still stores the Message", async () => {
    const raw = email({
      authenticationResults: [
        "mx.cloudflare.net; dkim=fail (signature did not verify) header.d=example.org; spf=softfail smtp.mailfrom=example.org; dmarc=fail policy.dmarc=none header.from=example.org",
      ],
    });
    expect(await authenticationOf(raw)).toEqual({ spf: "softfail", dkim: "fail", dmarc: "fail" });
  });

  it("records the verdicts on Unmatched messages too", async () => {
    const raw = email({ authenticationResults: ["mx.cloudflare.net; spf=none; dkim=none; dmarc=none"] });
    expect(await authenticationOf(raw, "sales@example.com")).toEqual({ spf: "none", dkim: "none", dmarc: "none" });
  });

  it("stores the verdicts as unavailable when the header is missing", async () => {
    expect(await authenticationOf(email({}))).toEqual(unavailable);
  });

  it("reads only the first header, never a later one or the joined value", async () => {
    const raw = email({
      authenticationResults: [
        "mx.cloudflare.net; dkim=fail header.d=example.org; spf=fail smtp.mailfrom=example.org; dmarc=fail header.from=example.org",
        "mx.cloudflare.net; dkim=pass; spf=pass; dmarc=pass",
      ],
    });
    expect(await authenticationOf(raw)).toEqual({ spf: "fail", dkim: "fail", dmarc: "fail" });
  });

  it("trusts no verdict when the first header is not from Cloudflare", async () => {
    const raw = email({
      authenticationResults: [
        "mx.attacker.example; dkim=pass; spf=pass; dmarc=pass",
        "mx.cloudflare.net; dkim=pass; spf=pass; dmarc=pass",
      ],
    });
    expect(await authenticationOf(raw)).toEqual(unavailable);
  });

  it("trusts no verdict from a header that only looks like Cloudflare's", async () => {
    const raw = email({ authenticationResults: ["mx.cloudflare.net.attacker.example; dkim=pass; spf=pass; dmarc=pass"] });
    expect(await authenticationOf(raw)).toEqual(unavailable);
  });
});
