import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAddress, addDomains, call, json, resetBucket, resetDatabase } from "./support/api";
import { email, sleep } from "./support/emails";
import { resetFakeCloudflare } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { deliver } from "./support/inbound";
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

async function receiveInOrder(subjects: string[], to = "contact@example.com") {
  for (const subject of subjects) {
    expect((await deliver(email({ subject, to }), { to })).threw).toBeNull();
    await sleep(3);
  }
}

describe("the inbox list", () => {
  it("lists Messages newest first, page by page", async () => {
    const domains = await addDomains("example.com");
    await addAddress(domains["example.com"]!, "contact");
    await receiveInOrder(["first", "second", "third"]);

    const page1 = await json<Listed>("/messages?limit=2");
    expect(page1.messages.map((message) => message.subject)).toEqual(["third", "second"]);
    expect(page1.nextCursor).toEqual(expect.any(String));

    const page2 = await json<Listed>(`/messages?limit=2&cursor=${page1.nextCursor}`);
    expect(page2.messages.map((message) => message.subject)).toEqual(["first"]);
    expect(page2.nextCursor).toBeNull();
  });

  it("refuses a cursor it did not issue, and answers 404 for an unknown Message", async () => {
    expect((await call("/messages?cursor=not-a-cursor")).status).toBe(400);
    expect((await call(`/messages/${crypto.randomUUID()}`)).status).toBe(404);
  });

  it("requires sign-in", async () => {
    const { exports } = await import("cloudflare:workers");
    expect((await exports.default.fetch("http://example.com/api/messages")).status).toBe(401);
  });
});
