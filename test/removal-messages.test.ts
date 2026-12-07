import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "./fixtures/html.eml?raw";
import { addAddress, addDomains, call, json, resetBucket, resetDatabase } from "./support/api";
import { email } from "./support/emails";
import { resetFakeCloudflare, seedDestination } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { bucketKeys, deliver } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Listed = { messages: { id: string; subject: string; addressId: string | null; recipient: string }[] };

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  await resetDatabase();
  await resetBucket();
});

afterEach(() => vi.restoreAllMocks());

async function receive(to: string, raw = email({ to })) {
  expect((await deliver(raw, { to })).threw).toBeNull();
}

describe("removing an Address", () => {
  it("keeps its Messages, with the address they were sent to, in the inbox and Domain filter", async () => {
    const domains = await addDomains("example.com");
    const contact = await addAddress(domains["example.com"]!, "contact");
    await receive("contact@example.com", email({ subject: "kept" }));

    expect((await call(`/addresses/${contact}`, { method: "DELETE" })).status).toBe(204);

    const expected = [expect.objectContaining({ subject: "kept", addressId: null, recipient: "contact@example.com" })];
    expect((await json<Listed>("/messages")).messages).toEqual(expected);
    expect((await json<Listed>(`/messages?domain=${domains["example.com"]}`)).messages).toEqual(expected);
    expect((await json<Listed>(`/messages?address=${contact}`)).messages).toEqual([]);
    const detail = await json<{ id: string }>(`/messages/${(await json<Listed>("/messages")).messages[0]!.id}`);
    expect(detail).toMatchObject({ addressId: null, recipient: "contact@example.com" });
  });
});

describe("removing a Domain", () => {
  it("previews how many Messages, Unmatched messages included, will be deleted", async () => {
    const domains = await addDomains("example.com", "example.net");
    await addAddress(domains["example.com"]!, "contact");
    await addAddress(domains["example.net"]!, "info");
    await receive("contact@example.com");
    await receive("contact@example.com");
    await receive("stray@example.com");
    await receive("info@example.net");

    const preview = await json<{ messageCount: number }>(`/domains/${domains["example.com"]}/removal-preview`);

    expect(preview.messageCount).toBe(3);
  });

  it("deletes its Messages, their records and every R2 file, and leaves other Domains alone", async () => {
    const domains = await addDomains("example.com", "example.net");
    const contact = await addAddress(domains["example.com"]!, "contact");
    await addAddress(domains["example.net"]!, "info");
    seedDestination("me@example.net", true);
    const destination = await json<{ id: string }>("/forwarding-destinations", {
      method: "POST",
      body: JSON.stringify({ email: "me@example.net" }),
    });
    await json(`/addresses/${contact}`, { method: "PATCH", body: JSON.stringify({ destinationIds: [destination.id] }) });
    await receive("contact@example.com", html);
    await receive("stray@example.com");
    await receive("info@example.net", email({ subject: "survivor" }));
    const removedId = (await json<Listed>(`/messages?domain=${domains["example.com"]}`)).messages[0]!.id;
    // Files a failed insert left behind, more than one R2 delete call takes.
    const prefix = `domains/${domains["example.com"]}/`;
    for (let index = 0; index < 1100; index += 1) {
      await env.MAIL_BUCKET.put(`${prefix}messages/orphan-${index}/raw.eml`, "orphan");
    }

    const removed = await call(`/domains/${domains["example.com"]}`, {
      method: "DELETE",
      body: JSON.stringify({ confirm: "example.com" }),
    });

    expect(removed.status).toBe(204);
    expect(await bucketKeys(prefix)).toEqual([]);
    expect(await bucketKeys(`domains/${domains["example.net"]}/`)).toHaveLength(1);
    expect((await json<Listed>("/messages")).messages.map((message) => message.subject)).toEqual(["survivor"]);
    expect((await json<Listed>("/messages?view=unmatched")).messages).toEqual([]);
    expect((await call(`/messages/${removedId}`)).status).toBe(404);
  }, 60_000);
});
