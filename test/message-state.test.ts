import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAddress, addDomains, call, json, resetBucket, resetDatabase } from "./support/api";
import { email } from "./support/emails";
import { resetFakeCloudflare } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { deliver } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Row = { id: string; subject: string; read: boolean; archived: boolean };
type Listed = { messages: Row[] };
type InboxNavigation = {
  domains: {
    id: string;
    name: string;
    unmatchedUnread: number;
    addresses: { id: string; localPart: string; displayName: string; unread: number }[];
  }[];
};

let domainId: string;
let contactId: string;
let salesId: string;

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  await resetDatabase();
  await resetBucket();
  const domains = await addDomains("example.com");
  domainId = domains["example.com"]!;
  contactId = await addAddress(domainId, "contact");
  salesId = await addAddress(domainId, "sales");
});

afterEach(() => vi.restoreAllMocks());

async function receive(subject: string, to: string) {
  expect((await deliver(email({ subject, to }), { to })).threw).toBeNull();
}

function bySubject(listed: Listed, subject: string): Row {
  const row = listed.messages.find((message) => message.subject === subject);
  if (!row) throw new Error(`No Message "${subject}" in the list`);
  return row;
}

function update(body: unknown) {
  return call("/messages", { method: "PATCH", body: JSON.stringify(body) });
}

describe("read and unread", () => {
  it("marks a Message read when its detail is opened, and unread again on request", async () => {
    await receive("hello", "contact@example.com");
    const { id } = bySubject(await json<Listed>("/messages"), "hello");
    expect(bySubject(await json<Listed>("/messages"), "hello").read).toBe(false);

    expect(await json<Row>(`/messages/${id}`)).toMatchObject({ read: true });
    expect(bySubject(await json<Listed>("/messages"), "hello").read).toBe(true);

    expect((await update({ ids: [id], read: false })).status).toBe(200);
    expect(bySubject(await json<Listed>("/messages"), "hello").read).toBe(false);
  });
});

describe("Archive", () => {
  it("moves Messages out of the inbox and back, in bulk, leaving read state unchanged", async () => {
    await receive("one", "contact@example.com");
    await receive("two", "sales@example.com");
    await receive("three", "contact@example.com");
    const listed = await json<Listed>("/messages");
    const one = bySubject(listed, "one");
    const two = bySubject(listed, "two");
    await update({ ids: [one.id], read: true });

    expect(await json(`/messages`, { method: "PATCH", body: JSON.stringify({ ids: [one.id, two.id], archived: true }) })).toEqual({
      updated: 2,
    });

    expect((await json<Listed>("/messages")).messages.map((message) => message.subject)).toEqual(["three"]);
    const archived = await json<Listed>("/messages?archived=1");
    expect(archived.messages.map((message) => ({ subject: message.subject, read: message.read, archived: message.archived })).sort((a, b) => a.subject.localeCompare(b.subject))).toEqual([
      { subject: "one", read: true, archived: true },
      { subject: "two", read: false, archived: true },
    ]);

    await update({ ids: [two.id], archived: false });
    expect((await json<Listed>("/messages")).messages.map((message) => message.subject).sort()).toEqual(["three", "two"]);
  });

  it("marks several Messages read or unread at once", async () => {
    await receive("one", "contact@example.com");
    await receive("two", "contact@example.com");
    const ids = (await json<Listed>("/messages")).messages.map((message) => message.id);

    await update({ ids, read: true });
    expect((await json<Listed>("/messages")).messages.every((message) => message.read)).toBe(true);
    await update({ ids, read: false });
    expect((await json<Listed>("/messages")).messages.every((message) => !message.read)).toBe(true);
  });

  it("works for Unmatched messages too", async () => {
    await receive("stray", "nobody@example.com");
    const { id } = bySubject(await json<Listed>("/messages?view=unmatched"), "stray");

    await json(`/messages/${id}`);
    await update({ ids: [id], archived: true });

    expect((await json<Listed>("/messages?view=unmatched")).messages).toEqual([]);
    expect(bySubject(await json<Listed>("/messages?view=unmatched&archived=1"), "stray")).toMatchObject({ read: true, archived: true });
  });

  it.each([
    [{ ids: [], read: true }],
    [{ ids: ["x"] }],
    [{ ids: "x", read: true }],
    [{ ids: ["x"], read: "yes" }],
    [{ ids: Array.from({ length: 501 }, (_, index) => `id-${index}`), read: true }],
  ])("refuses an invalid state change %#", async (body) => {
    expect((await update(body)).status).toBe(400);
  });
});

describe("unread counts", () => {
  it("counts unread, non-Archived Messages per Address and Unmatched messages per Domain", async () => {
    await receive("a", "contact@example.com");
    await receive("b", "contact@example.com");
    await receive("c", "contact@example.com");
    await receive("d", "sales@example.com");
    await receive("e", "nobody@example.com");
    await receive("f", "other@example.com");
    const listed = await json<Listed>("/messages");
    await update({ ids: [bySubject(listed, "a").id], read: true });
    await update({ ids: [bySubject(listed, "b").id], archived: true });

    expect(await json<InboxNavigation>("/inbox-navigation")).toEqual({
      domains: [
        {
          id: domainId,
          name: "example.com",
          unmatchedUnread: 2,
          addresses: [
            { id: contactId, localPart: "contact", displayName: "", unread: 1 },
            { id: salesId, localPart: "sales", displayName: "", unread: 1 },
          ],
        },
      ],
    });
  });
});
