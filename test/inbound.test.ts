import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plain from "./fixtures/plain.eml?raw";
import { addAddress, addDomains, json, resetBucket, resetDatabase } from "./support/api";
import { email } from "./support/emails";
import { resetFakeCloudflare } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { bucketKeys, deliver } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Listed = { messages: { id: string; subject: string }[]; nextCursor: string | null };

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  await resetDatabase();
  await resetBucket();
});

afterEach(() => vi.restoreAllMocks());

describe("inbound mail for an Address", () => {
  it("stores the raw email in R2 and the parsed Message, matching the local part case-insensitively", async () => {
    const domains = await addDomains("example.com");
    const addressId = await addAddress(domains["example.com"]!, "contact");

    const delivery = await deliver(plain, { to: "Contact@example.com" });

    expect(delivery).toMatchObject({ rejected: null, threw: null });
    const listed = await json<Listed>("/messages");
    expect(listed.messages).toHaveLength(1);
    expect(listed.messages[0]).toMatchObject({
      domainId: domains["example.com"],
      addressId,
      recipient: "contact@example.com",
      from: { address: "alice@example.org", name: "Alice Sender" },
      subject: "Quarterly invoice",
      snippet: "Hello, Please find the quarterly invoice details below. Thanks, Alice",
      sentAt: "2026-12-07T10:00:00.000Z",
    });
    expect(listed.messages[0]).not.toHaveProperty("text");

    const detail = await json<Record<string, unknown>>(`/messages/${listed.messages[0]!.id}`);
    expect(detail).toMatchObject({
      from: { address: "alice@example.org", name: "Alice Sender" },
      to: [{ address: "Contact@example.com", name: "Contact" }],
      cc: [{ address: "bob@example.net", name: "Bob" }],
      replyTo: [{ address: "replies@example.org", name: "Replies" }],
      messageId: "<plain-1@example.org>",
      inReplyTo: "<earlier-1@example.com>",
      references: "<root-1@example.com> <earlier-1@example.com>",
      text: expect.stringContaining("Please find the quarterly invoice details below."),
    });

    const keys = await bucketKeys();
    expect(keys).toEqual([`domains/${domains["example.com"]}/messages/${listed.messages[0]!.id}/raw.eml`]);
    const stored = await (await import("cloudflare:workers")).env.MAIL_BUCKET.get(keys[0]!);
    expect(await stored!.text()).toBe(plain);
  });

  it("refuses mail for a zone that is not a Domain permanently and stores nothing", async () => {
    await addDomains("example.com");

    const delivery = await deliver(plain, { to: "contact@example.net" });

    expect(delivery.threw).toBeNull();
    expect(delivery.rejected).toEqual(expect.any(String));
    expect((await json<Listed>("/messages")).messages).toEqual([]);
    expect(await bucketKeys()).toEqual([]);
  });
});

describe("one Message per recipient Address", () => {
  it("stores an email sent to two Addresses once under each, each with its own state", async () => {
    const domains = await addDomains("example.com");
    const contact = await addAddress(domains["example.com"]!, "contact");
    const sales = await addAddress(domains["example.com"]!, "sales");
    const raw = email({ to: "contact@example.com, sales@example.com", messageId: "<two@example.org>" });

    await deliver(raw, { to: "contact@example.com" });
    await deliver(raw, { to: "sales@example.com" });

    const listed = await json<{ messages: { addressId: string; read: boolean }[] }>("/messages");
    expect(listed.messages.map((message) => message.addressId).sort()).toEqual([contact, sales].sort());
  });

  it("recognises a retry for the same Address by its Message-ID and stores nothing new", async () => {
    const domains = await addDomains("example.com");
    await addAddress(domains["example.com"]!, "contact");
    const raw = email({ messageId: "<retry@example.org>" });

    const first = await deliver(raw, { to: "contact@example.com" });
    const retry = await deliver(raw, { to: "contact@example.com" });

    expect(first).toMatchObject({ rejected: null, threw: null });
    expect(retry).toMatchObject({ rejected: null, threw: null });
    expect((await json<{ messages: unknown[] }>("/messages")).messages).toHaveLength(1);
    expect((await bucketKeys()).filter((key) => key.endsWith("raw.eml"))).toHaveLength(1);
  });

  it("stores one Message when two deliveries of the same email race", async () => {
    const domains = await addDomains("example.com");
    await addAddress(domains["example.com"]!, "contact");
    const raw = email({ messageId: "<race@example.org>" });

    const deliveries = await Promise.all([
      deliver(raw, { to: "contact@example.com" }),
      deliver(raw, { to: "contact@example.com" }),
    ]);

    expect(deliveries.map((delivery) => delivery.threw)).toEqual([null, null]);
    expect((await json<{ messages: unknown[] }>("/messages")).messages).toHaveLength(1);
  });

  it("always stores mail without a Message-ID, even when it arrives twice", async () => {
    const domains = await addDomains("example.com");
    await addAddress(domains["example.com"]!, "contact");
    const raw = email({ messageId: null });

    await deliver(raw, { to: "contact@example.com" });
    await deliver(raw, { to: "contact@example.com" });

    expect((await json<{ messages: unknown[] }>("/messages")).messages).toHaveLength(2);
  });
});
