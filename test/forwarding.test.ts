import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAddress, addDomains, call, json, resetBucket, resetDatabase } from "./support/api";
import { email } from "./support/emails";
import { resetFakeCloudflare, seedDestination } from "./support/fake-cloudflare";
import { failQueries, resetDatabaseFaults } from "./support/fake-database";
import { resetFakeResend } from "./support/fake-resend";
import { bucketKeys, bucketWithoutDeletes, deliver, failingBucket } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Detail = { forwards: { destination: string; outcome: string; reason: string | null }[] };
type Listed = { messages: { id: string }[] };

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  resetDatabaseFaults();
  await resetDatabase();
  await resetBucket();
});

afterEach(() => {
  resetDatabaseFaults();
  vi.restoreAllMocks();
});

/** contact@example.com, forwarding to the given destinations (verified in Cloudflare when selected). */
async function contactForwardingTo(...destinations: string[]) {
  const domains = await addDomains("example.com");
  const addressId = await addAddress(domains["example.com"]!, "contact");
  const ids: string[] = [];
  for (const destination of destinations) {
    seedDestination(destination, true);
    ids.push((await json<{ id: string }>("/forwarding-destinations", { method: "POST", body: JSON.stringify({ email: destination }) })).id);
  }
  await json(`/addresses/${addressId}`, { method: "PATCH", body: JSON.stringify({ destinationIds: ids }) });
  return { domainId: domains["example.com"]!, addressId, destinationIds: ids };
}

async function onlyMessage(): Promise<Detail & { id: string }> {
  const listed = await json<Listed>("/messages");
  expect(listed.messages).toHaveLength(1);
  return json<Detail & { id: string }>(`/messages/${listed.messages[0]!.id}`);
}

describe("forwarding a stored Message", () => {
  it("copies a new Message to every selected Forwarding destination and records each outcome", async () => {
    await contactForwardingTo("me@example.net", "team@example.net");

    const delivery = await deliver(email({}), { to: "contact@example.com" });

    expect(delivery).toMatchObject({ rejected: null, threw: null });
    expect(delivery.forwarded.sort()).toEqual(["me@example.net", "team@example.net"]);
    expect((await onlyMessage()).forwards).toEqual(
      expect.arrayContaining([
        { destination: "me@example.net", outcome: "forwarded", reason: null },
        { destination: "team@example.net", outcome: "forwarded", reason: null },
      ]),
    );
  });

  it("forwards nothing for a duplicate", async () => {
    await contactForwardingTo("me@example.net");
    const raw = email({ messageId: "<once@example.org>" });

    await deliver(raw, { to: "contact@example.com" });
    const retry = await deliver(raw, { to: "contact@example.com" });

    expect(retry).toMatchObject({ threw: null, forwardAttempts: [] });
  });

  it("forwards nothing for a duplicate even when cleaning up its files fails", async () => {
    await contactForwardingTo("me@example.net");
    const raw = email({ messageId: "<cleanup@example.org>" });
    await deliver(raw, { to: "contact@example.com" });

    const retry = await deliver(raw, { to: "contact@example.com", env: { MAIL_BUCKET: bucketWithoutDeletes } });

    expect(retry).toMatchObject({ threw: null, rejected: null, forwardAttempts: [] });
  });

  it("records a failed forward with its reason and still accepts the mail", async () => {
    await contactForwardingTo("me@example.net", "team@example.net");

    const delivery = await deliver(email({}), {
      to: "contact@example.com",
      failForwards: { "team@example.net": "mailbox unavailable" },
    });

    expect(delivery).toMatchObject({ rejected: null, threw: null, forwarded: ["me@example.net"] });
    expect((await onlyMessage()).forwards).toEqual(
      expect.arrayContaining([
        { destination: "me@example.net", outcome: "forwarded", reason: null },
        { destination: "team@example.net", outcome: "failed", reason: "mailbox unavailable" },
      ]),
    );
  });

  it("records a destination Cloudflare no longer considers verified as skipped", async () => {
    await contactForwardingTo("me@example.net");

    const delivery = await deliver(email({}), {
      to: "contact@example.com",
      failForwards: { "me@example.net": "destination address is not verified" },
    });

    expect(delivery.threw).toBeNull();
    expect((await onlyMessage()).forwards).toEqual([
      { destination: "me@example.net", outcome: "skipped_unverified", reason: "destination address is not verified" },
    ]);
  });

  it("keeps the forward history after the Forwarding destination is removed", async () => {
    const { destinationIds } = await contactForwardingTo("me@example.net");
    await deliver(email({}), { to: "contact@example.com" });

    expect((await call(`/forwarding-destinations/${destinationIds[0]}`, { method: "DELETE" })).status).toBe(204);

    expect((await onlyMessage()).forwards).toEqual([{ destination: "me@example.net", outcome: "forwarded", reason: null }]);
  });
});

describe("a failed save never blocks forwarding (ADR-0008)", () => {
  it("accepts the mail when the save fails but a Forwarding destination got a copy", async () => {
    await contactForwardingTo("me@example.net", "team@example.net");

    const delivery = await deliver(email({}), {
      to: "contact@example.com",
      env: { MAIL_BUCKET: failingBucket },
      failForwards: { "team@example.net": "mailbox unavailable" },
    });

    expect(delivery).toMatchObject({ rejected: null, threw: null, forwarded: ["me@example.net"] });
    expect((await json<Listed>("/messages")).messages).toEqual([]);
  });

  it("fails temporarily when the save fails and the Address has no Forwarding destinations", async () => {
    await contactForwardingTo();

    const delivery = await deliver(email({}), { to: "contact@example.com", env: { MAIL_BUCKET: failingBucket } });

    expect(delivery.threw).toBeInstanceOf(Error);
    expect(delivery.rejected).toBeNull();
    expect((await json<Listed>("/messages")).messages).toEqual([]);
  });

  it("fails temporarily when the save fails and every forward fails", async () => {
    await contactForwardingTo("me@example.net");

    const delivery = await deliver(email({}), {
      to: "contact@example.com",
      env: { MAIL_BUCKET: failingBucket },
      failForwards: { "me@example.net": "mailbox unavailable" },
    });

    expect(delivery.threw).toBeInstanceOf(Error);
    expect(delivery.rejected).toBeNull();
  });

  it("forwards when the Message row cannot be written, and writes no row after its files", async () => {
    await contactForwardingTo("me@example.net");
    failQueries(/insert into "messages"/);

    const delivery = await deliver(email({}), { to: "contact@example.com" });
    resetDatabaseFaults();

    expect(delivery).toMatchObject({ rejected: null, threw: null, forwarded: ["me@example.net"] });
    expect((await json<Listed>("/messages")).messages).toEqual([]);
  });

  it("fails temporarily when the save fails and the Forwarding destinations cannot be read either", async () => {
    await contactForwardingTo("me@example.net");
    failQueries(/insert into "messages"/);
    failQueries(/address_destinations/);

    const delivery = await deliver(email({}), { to: "contact@example.com" });
    resetDatabaseFaults();

    expect(delivery.threw).toBeInstanceOf(Error);
    expect(delivery).toMatchObject({ rejected: null, forwardAttempts: [] });
  });

  it("writes no Message row when its raw email could not be written to R2", async () => {
    await contactForwardingTo();

    await deliver(email({}), { to: "contact@example.com", env: { MAIL_BUCKET: failingBucket } });

    expect((await json<Listed>("/messages")).messages).toEqual([]);
    expect(await bucketKeys()).toEqual([]);
  });
});
