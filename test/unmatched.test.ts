import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAddress, addDomains, json, resetBucket, resetDatabase } from "./support/api";
import { email } from "./support/emails";
import { resetFakeCloudflare } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { bucketKeys, deliver } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Listed = {
  messages: { id: string; domainId: string; addressId: string | null; recipient: string; unmatched: boolean; subject: string }[];
};

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  await resetDatabase();
  await resetBucket();
});

afterEach(() => vi.restoreAllMocks());

describe("Unmatched messages", () => {
  it("keeps mail to a local part that is not an Address, out of the inbox and in its own view", async () => {
    const domains = await addDomains("example.com", "example.net");
    await addAddress(domains["example.com"]!, "contact");

    const delivery = await deliver(email({ subject: "for sales", to: "Sales@example.com" }), { to: "Sales@example.com" });
    await deliver(email({ subject: "for info", to: "info@example.net" }), { to: "info@example.net" });

    expect(delivery).toMatchObject({ rejected: null, threw: null, forwardAttempts: [] });
    expect((await json<Listed>("/messages")).messages).toEqual([]);
    const unmatched = await json<Listed>("/messages?view=unmatched");
    expect(unmatched.messages.map((message) => message.subject).sort()).toEqual(["for info", "for sales"]);
    const forDomain = await json<Listed>(`/messages?view=unmatched&domain=${domains["example.com"]}`);
    expect(forDomain.messages).toEqual([
      expect.objectContaining({ subject: "for sales", recipient: "sales@example.com", unmatched: true, addressId: null }),
    ]);
  });

  it("refuses Unmatched messages permanently on a Domain set to reject them, and stores nothing", async () => {
    const domains = await addDomains("example.com");
    await json(`/domains/${domains["example.com"]}`, { method: "PATCH", body: JSON.stringify({ rejectUnmatched: true }) });
    await addAddress(domains["example.com"]!, "contact");

    const refused = await deliver(email({}), { to: "nobody@example.com" });
    const accepted = await deliver(email({}), { to: "contact@example.com" });

    expect(refused.rejected).toEqual(expect.any(String));
    expect(refused.threw).toBeNull();
    expect(accepted.rejected).toBeNull();
    expect((await json<Listed>("/messages?view=unmatched")).messages).toEqual([]);
    expect((await bucketKeys()).filter((key) => key.endsWith("raw.eml"))).toHaveLength(1);
  });

  it("deduplicates Unmatched messages on their Domain, local part and Message-ID", async () => {
    await addDomains("example.com");
    const raw = email({ messageId: "<unmatched@example.org>" });

    await deliver(raw, { to: "sales@example.com" });
    await deliver(raw, { to: "SALES@example.com" });
    await deliver(raw, { to: "billing@example.com" });

    const listed = await json<Listed>("/messages?view=unmatched");
    expect(listed.messages.map((message) => message.recipient).sort()).toEqual(["billing@example.com", "sales@example.com"]);
  });

  it("leaves an Unmatched message Unmatched after its Address is created", async () => {
    const domains = await addDomains("example.com");
    await deliver(email({ subject: "early" }), { to: "sales@example.com" });

    await addAddress(domains["example.com"]!, "sales");

    expect((await json<Listed>("/messages")).messages).toEqual([]);
    expect((await json<Listed>("/messages?view=unmatched")).messages).toEqual([
      expect.objectContaining({ subject: "early", unmatched: true, addressId: null }),
    ]);
  });
});
