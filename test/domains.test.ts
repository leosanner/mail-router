import { createExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { createDb } from "../worker/db/client";
import {
  failNextCloudflare,
  resetFakeCloudflare,
  seedDns,
  seedZones,
  setZoneCatchAll,
  setZoneRouting,
  unlockRoutingRecords,
  zoneSnapshot,
} from "./support/fake-cloudflare";
import { failNextResendCreate, resendSnapshot, resetFakeResend, seedResendDomain, setResendDomain } from "./support/fake-resend";
import { signToken, stubNeonAuthJwks } from "./support/neon-auth";

async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await signToken({ sub: "user-123", email: "owner@example.com" })}`);
  return exports.default.fetch(`http://example.com/api${path}`, { ...init, headers });
}

function postDomain(body: unknown) {
  return call("/domains", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  const databaseUrl = (env as unknown as { DATABASE_URL: string }).DATABASE_URL;
  await createDb(databaseUrl).execute(sql`delete from domains`);
});
afterEach(() => vi.restoreAllMocks());

describe("Cloudflare zones", () => {
  it("cannot be listed without access", async () => {
    const res = await exports.default.fetch("http://example.com/api/zones");

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("lists the zones the token can see, none of them a Domain yet", async () => {
    seedZones([
      { id: "zone-example-com", name: "example.com" },
      { id: "zone-example-org", name: "example.org" },
    ]);

    const res = await call("/zones");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      zones: [
        { id: "zone-example-com", name: "example.com", added: false },
        { id: "zone-example-org", name: "example.org", added: false },
      ],
    });
  });

  it("follows Cloudflare's pages so no zone is left off the list", async () => {
    seedZones(
      Array.from({ length: 51 }, (_, index) => ({
        id: `zone-${index}`,
        name: `zone-${index}.example.com`,
      })),
    );

    const res = await call("/zones");

    expect(res.status).toBe(200);
    const body = (await res.json()) as { zones: { id: string }[] };
    expect(body.zones).toHaveLength(51);
    expect(body.zones.at(-1)?.id).toBe("zone-50");
  });

  it("marks a zone once the Owner adds it as a Domain", async () => {
    seedZones([{ id: "zone-example-com", name: "Example.COM" }]);

    const created = await postDomain({ zoneId: "zone-example-com", sending: true });

    expect(created.status).toBe(201);
    const domain = await created.json();
    expect(domain).toMatchObject({
      name: "example.com",
      zoneId: "zone-example-com",
      sendingRequested: true,
      rejectUnmatched: false,
      sending: { status: "not_set_up", error: null, records: [] },
      receiving: { status: "not_set_up" },
    });

    const zones = await call("/zones");
    expect(await zones.json()).toEqual({
      zones: [{ id: "zone-example-com", name: "Example.COM", added: true }],
    });
  });
});

describe("Domains", () => {
  it("lists Domains with Sending and Receiving not set up", async () => {
    seedZones([
      { id: "zone-example-com", name: "example.com" },
      { id: "zone-example-org", name: "example.org" },
    ]);
    await postDomain({ zoneId: "zone-example-org", sending: false });
    await postDomain({ zoneId: "zone-example-com", sending: true });

    const res = await call("/domains");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      domains: [
        {
          id: expect.any(String),
          name: "example.com",
          zoneId: "zone-example-com",
          sendingRequested: true,
          rejectUnmatched: false,
          sending: { status: "not_set_up", error: null, records: [] },
          receiving: { status: "not_set_up" },
        },
        {
          id: expect.any(String),
          name: "example.org",
          zoneId: "zone-example-org",
          sendingRequested: false,
          rejectUnmatched: false,
          sending: { status: "not_set_up", error: null, records: [] },
          receiving: { status: "not_set_up" },
        },
      ],
    });
  });

  it("refuses a zone the token cannot see, and does not record a Domain", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);

    const res = await postDomain({ zoneId: "zone-missing", sending: true });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "not_a_zone" });
    expect(await (await call("/domains")).json()).toEqual({ domains: [] });
  });

  it("refuses to add the same zone twice", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    await postDomain({ zoneId: "zone-example-com", sending: true });

    const res = await postDomain({ zoneId: "zone-example-com", sending: false });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "domain_exists" });
    const listed = (await (await call("/domains")).json()) as { domains: unknown[] };
    expect(listed.domains).toHaveLength(1);
  });

  it.each([
    ["the API token", { CLOUDFLARE_API_TOKEN: "" }, ["CLOUDFLARE_API_TOKEN"]],
    ["the account id", { CLOUDFLARE_ACCOUNT_ID: " " }, ["CLOUDFLARE_ACCOUNT_ID"]],
    ["both", { CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" }, ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]],
  ])("names %s when Cloudflare is not configured", async (_case, overrides, settings) => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    const request = new Request("http://example.com/api/zones", {
      headers: { authorization: `Bearer ${await signToken()}` },
    });

    const res = await worker.fetch(request, { ...env, ...overrides }, createExecutionContext());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "instance_misconfigured", settings });
  });
});

describe("Receiving setup", () => {
  async function addExampleDomain() {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    const res = await postDomain({ zoneId: "zone-example-com", sending: false });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string };
  }

  it("plans Email Routing and a catch-all for a fresh zone, with nothing to confirm", async () => {
    const domain = await addExampleDomain();

    const res = await call(`/domains/${domain.id}/setup-plan`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      changes: [
        { id: "dmarc", kind: "dmarc", action: "create", requiresConfirmation: false },
        { id: "email-routing", kind: "email_routing", action: "create", requiresConfirmation: false },
        { id: "catch-all", kind: "catch_all", action: "create", requiresConfirmation: false },
      ],
    });
  });

  it("turns on Email Routing and points the catch-all at this Worker", async () => {
    const domain = await addExampleDomain();

    const res = await call(`/domains/${domain.id}/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: [] }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: domain.id,
      receiving: { status: "active" },
      created: { emailRouting: true, catchAll: true },
    });
    expect(zoneSnapshot("zone-example-com")).toMatchObject({
      routing: { enabled: true, status: "ready" },
      records: expect.arrayContaining([
        expect.objectContaining({ type: "MX", name: "example.com", content: "route1.mx.cloudflare.net", locked: true }),
        expect.objectContaining({ type: "MX", name: "example.com", content: "route2.mx.cloudflare.net", locked: true }),
        expect.objectContaining({ type: "MX", name: "example.com", content: "route3.mx.cloudflare.net", locked: true }),
        expect.objectContaining({
          type: "TXT",
          name: "example.com",
          content: "v=spf1 include:_spf.mx.cloudflare.net ~all",
          locked: true,
        }),
        expect.objectContaining({
          type: "TXT",
          name: "cf2024-1._domainkey.example.com",
          content: "v=DKIM1; k=rsa; p=cloudflare-email-routing",
          locked: true,
        }),
      ]),
      catchAll: {
        enabled: true,
        name: "Mail Router",
        matchers: [{ type: "all" }],
        actions: [{ type: "worker", value: ["mail-router"] }],
      },
    });
  });

  async function setUp(domainId: string) {
    const res = await call(`/domains/${domainId}/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: [] }),
    });
    expect(res.status).toBe(200);
    return res;
  }

  it("changes nothing when Receiving is already set up", async () => {
    const domain = await addExampleDomain();
    await setUp(domain.id);
    const before = zoneSnapshot("zone-example-com");

    const plan = await call(`/domains/${domain.id}/setup-plan`);
    const planned = (await plan.json()) as { changes: { id: string; action: string; requiresConfirmation: boolean }[] };
    expect(planned.changes.every((change) => !change.requiresConfirmation)).toBe(true);
    expect(planned.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "email-routing", action: "keep" }),
        expect.objectContaining({ id: "catch-all", action: "keep" }),
        expect.objectContaining({ id: "dmarc", action: "keep" }),
      ]),
    );

    await setUp(domain.id);
    expect(zoneSnapshot("zone-example-com")).toEqual(before);
  });

  it("names the failed step and completes when setup is run again", async () => {
    const domain = await addExampleDomain();
    failNextCloudflare({
      method: "PUT",
      path: "/email/routing/rules/catch_all",
      code: 9000,
      message: "rule write failed",
    });

    const failed = await call(`/domains/${domain.id}/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: [] }),
    });

    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({
      error: "provider_error",
      provider: "cloudflare",
      step: "set_catch_all",
      message: "rule write failed",
    });
    expect(zoneSnapshot("zone-example-com")?.catchAll).toBeNull();

    const again = await setUp(domain.id);
    expect(await again.json()).toMatchObject({
      receiving: { status: "active" },
      created: { emailRouting: true, catchAll: true },
    });
  });

  it("reports Receiving as not set up, active, or needs attention", async () => {
    const domain = await addExampleDomain();

    const before = await call(`/domains/${domain.id}`);
    expect(before.status).toBe(200);
    expect(await before.json()).toMatchObject({ receiving: { status: "not_set_up" } });

    await setUp(domain.id);
    const active = await call(`/domains/${domain.id}`);
    expect(await active.json()).toMatchObject({ receiving: { status: "active" }, created: { emailRouting: true, catchAll: true } });

    setZoneRouting("zone-example-com", { enabled: false, status: "unconfigured" });
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ receiving: { status: "needs_attention" } });

    setZoneRouting("zone-example-com", { enabled: true, status: "ready" });
    setZoneCatchAll("zone-example-com", {
      enabled: false,
      name: "Old rule",
      matchers: [{ type: "all" }],
      actions: [{ type: "drop", value: [] }],
    });
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ receiving: { status: "needs_attention" } });

    setZoneCatchAll("zone-example-com", {
      enabled: true,
      name: "Mail Router",
      matchers: [{ type: "all" }],
      actions: [{ type: "worker", value: ["mail-router"] }],
    });
    unlockRoutingRecords("zone-example-com");
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ receiving: { status: "needs_attention" } });
  });

  it("turns Email Routing back on when it was switched off after setup", async () => {
    const domain = await addExampleDomain();
    await setUp(domain.id);
    setZoneRouting("zone-example-com", { enabled: false, status: "unconfigured" });

    await setUp(domain.id);

    expect(zoneSnapshot("zone-example-com")?.routing).toEqual({ enabled: true, status: "ready" });
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ receiving: { status: "active" } });
  });

  it("locks Email Routing's records again when they were unlocked", async () => {
    const domain = await addExampleDomain();
    await setUp(domain.id);
    unlockRoutingRecords("zone-example-com");

    await setUp(domain.id);

    const zone = zoneSnapshot("zone-example-com");
    expect(zone?.routing).toEqual({ enabled: true, status: "ready" });
    const managed = zone?.records.filter((record) => record.managedByEmailRouting) ?? [];
    expect(managed.length).toBeGreaterThan(0);
    expect(managed.every((record) => record.locked)).toBe(true);
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ receiving: { status: "active" } });
  });
});

describe("setup that changes existing DNS", () => {
  async function addDomain() {
    const res = await postDomain({ zoneId: "zone-example-com", sending: false });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string };
  }

  function seedGoogleWorkspace() {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    seedDns("zone-example-com", [
      { type: "MX", name: "example.com", content: "aspmx.l.google.com", priority: 1 },
      { type: "MX", name: "example.com", content: "alt1.aspmx.l.google.com", priority: 5 },
      { type: "TXT", name: "example.com", content: "v=spf1 include:_spf.google.com ~all" },
    ]);
  }

  it("asks before deleting another provider's MX records and before editing SPF", async () => {
    seedGoogleWorkspace();
    const domain = await addDomain();

    const res = await call(`/domains/${domain.id}/setup-plan`);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { changes: { action: string; requiresConfirmation: boolean; record?: { content: string } }[] };
    const confirmed = body.changes.filter((change) => change.requiresConfirmation);
    expect(confirmed).toEqual([
      expect.objectContaining({
        action: "delete",
        record: { type: "MX", name: "example.com", content: "aspmx.l.google.com" },
      }),
      expect.objectContaining({
        action: "delete",
        record: { type: "MX", name: "example.com", content: "alt1.aspmx.l.google.com" },
      }),
      expect.objectContaining({
        action: "change",
        record: { type: "TXT", name: "example.com", content: "v=spf1 include:_spf.google.com ~all" },
      }),
    ]);
  });

  async function setup(domainId: string, confirm: string[]) {
    return call(`/domains/${domainId}/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    });
  }

  it("refuses to apply until every change is confirmed, and changes nothing", async () => {
    seedGoogleWorkspace();
    const domain = await addDomain();
    const before = zoneSnapshot("zone-example-com");

    const res = await setup(domain.id, []);

    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; changes: { requiresConfirmation: boolean }[] };
    expect(body.error).toBe("confirmation_required");
    expect(body.changes.length).toBe(3);
    expect(body.changes.every((change) => change.requiresConfirmation)).toBe(true);
    expect(zoneSnapshot("zone-example-com")).toEqual(before);
  });

  it("deletes the other provider's MX records, keeps the rest of SPF, and adds monitoring DMARC", async () => {
    seedGoogleWorkspace();
    const domain = await addDomain();
    const plan = (await (await call(`/domains/${domain.id}/setup-plan`)).json()) as {
      changes: { id: string; requiresConfirmation: boolean }[];
    };

    const res = await setup(
      domain.id,
      plan.changes.filter((change) => change.requiresConfirmation).map((change) => change.id),
    );

    expect(res.status).toBe(200);
    const detail = (await res.json()) as { receiving: { status: string }; created: { dmarcRecordId: string | null } };
    expect(detail.receiving.status).toBe("active");
    const zone = zoneSnapshot("zone-example-com");
    expect(zone?.records.some((record) => record.type === "MX" && record.content.includes("google"))).toBe(false);
    expect(zone?.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "TXT", name: "example.com", content: "v=spf1 include:_spf.mx.cloudflare.net include:_spf.google.com ~all" }),
        expect.objectContaining({ type: "TXT", name: "_dmarc.example.com", content: "v=DMARC1; p=none" }),
      ]),
    );
    expect(detail.created.dmarcRecordId).toBe(zone?.records.find((record) => record.name === "_dmarc.example.com")?.id);

    const again = (await (await call(`/domains/${domain.id}/setup-plan`)).json()) as {
      changes: { requiresConfirmation: boolean }[];
    };
    expect(again.changes.some((change) => change.requiresConfirmation)).toBe(false);
  });

  it("leaves an existing DMARC record untouched", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    seedDns("zone-example-com", [{ type: "TXT", name: "_dmarc.example.com", content: "v=DMARC1; p=reject" }]);
    const domain = await addDomain();

    const res = await setup(domain.id, []);

    expect(res.status).toBe(200);
    const detail = (await res.json()) as { created: { dmarcRecordId: string | null } };
    expect(detail.created.dmarcRecordId).toBeNull();
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "_dmarc.example.com", content: "v=DMARC1; p=reject" })]),
    );
  });

  it("asks before replacing a catch-all that forwards elsewhere, and records the replacement", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    setZoneRouting("zone-example-com", { enabled: true, status: "ready" });
    setZoneCatchAll("zone-example-com", {
      enabled: true,
      name: "Forward to Gmail",
      matchers: [{ type: "all" }],
      actions: [{ type: "forward", value: ["owner@gmail.com"] }],
    });
    const domain = await addDomain();

    const plan = (await (await call(`/domains/${domain.id}/setup-plan`)).json()) as {
      changes: { id: string; action: string; requiresConfirmation: boolean; catchAll?: { type: string; value: string[] } }[];
    };
    const catchAll = plan.changes.find((change) => change.id === "catch-all");
    expect(catchAll).toMatchObject({
      action: "change",
      requiresConfirmation: true,
      catchAll: { type: "forward", value: ["owner@gmail.com"] },
    });

    const refused = await setup(domain.id, []);
    expect(refused.status).toBe(409);
    expect(zoneSnapshot("zone-example-com")?.catchAll?.actions).toEqual([{ type: "forward", value: ["owner@gmail.com"] }]);

    const applied = await setup(domain.id, ["catch-all"]);
    expect(applied.status).toBe(200);
    expect(await applied.json()).toMatchObject({ created: { catchAll: true, catchAllReplaced: true } });
    expect(zoneSnapshot("zone-example-com")?.catchAll?.actions).toEqual([{ type: "worker", value: ["mail-router"] }]);
  });
});

describe("Sending setup", () => {
  async function addSendingDomain() {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    const res = await postDomain({ zoneId: "zone-example-com", sending: true });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string };
  }

  function apply(domainId: string, confirm: string[] = []) {
    return call(`/domains/${domainId}/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    });
  }

  it("creates the Resend domain in the Instance region and writes every record it returns", async () => {
    const domain = await addSendingDomain();

    const plan = await call(`/domains/${domain.id}/setup-plan`);
    expect(await plan.json()).toMatchObject({
      sending: { region: "us-east-1", regionDiffers: false, error: null },
    });

    const res = await apply(domain.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sending: { status: "pending" }, receiving: { status: "active" } });

    const created = resendSnapshot()[0];
    expect(created).toMatchObject({
      name: "example.com",
      region: "us-east-1",
      returnPath: "send",
      capabilities: { sending: "enabled", receiving: "disabled" },
    });
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "TXT", name: "resend._domainkey.example.com", content: "p=resend-dkim" }),
        expect.objectContaining({
          type: "MX",
          name: "send.example.com",
          content: "feedback-smtp.us-east-1.amazonses.com",
          priority: 10,
        }),
        expect.objectContaining({ type: "TXT", name: "send.example.com", content: "v=spf1 include:amazonses.com ~all" }),
        expect.objectContaining({ type: "CNAME", name: "links.example.com", content: "links1.resend-dns.com", proxied: false }),
      ]),
    );
    expect(created?.verifyCalls).toBe(1);
  });

  it("reuses a Resend domain and reports when its region differs", async () => {
    seedResendDomain({ name: "example.com", region: "eu-west-1" });
    const domain = await addSendingDomain();

    const plan = await call(`/domains/${domain.id}/setup-plan`);
    expect(await plan.json()).toMatchObject({ sending: { region: "eu-west-1", regionDiffers: true } });
    expect(resendSnapshot()).toHaveLength(1);
  });

  it("plans Sending without creating the Resend domain or recording anything", async () => {
    failNextResendCreate("You have reached your domain limit.");
    const domain = await addSendingDomain();

    const res = await call(`/domains/${domain.id}/setup-plan`);

    expect(res.status).toBe(200);
    const plan = (await res.json()) as { changes: { id: string }[]; sending: unknown };
    expect(plan.sending).toEqual({ region: "us-east-1", regionDiffers: false, error: null });
    expect(plan.changes).toEqual(
      expect.arrayContaining([
        { id: "resend-domain", kind: "resend_domain", action: "create", requiresConfirmation: false },
      ]),
    );
    expect(resendSnapshot()).toEqual([]);
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({
      sending: { status: "not_set_up", error: null, records: [] },
    });
  });

  it("refuses setup that needs confirmation without touching Resend", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    seedDns("zone-example-com", [{ type: "MX", name: "example.com", content: "aspmx.l.google.com", priority: 1 }]);
    const domain = (await (await postDomain({ zoneId: "zone-example-com", sending: true })).json()) as { id: string };

    const refused = await apply(domain.id);

    expect(refused.status).toBe(409);
    expect(resendSnapshot()).toEqual([]);
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ sending: { status: "not_set_up" } });
  });

  it("refuses a Sending retry that needs confirmation without touching Resend", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    seedDns("zone-example-com", [{ type: "TXT", name: "resend._domainkey.example.com", content: "p=someone-else" }]);
    const domain = (await (await postDomain({ zoneId: "zone-example-com", sending: false })).json()) as { id: string };
    expect((await apply(domain.id)).status).toBe(200);

    const refused = await call(`/domains/${domain.id}/sending`, { method: "POST" });

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: "confirmation_required",
      changes: [expect.objectContaining({ id: "resend:TXT:resend._domainkey", requiresConfirmation: true })],
    });
    expect(resendSnapshot()).toEqual([]);
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ sendingRequested: false });

    const retried = await call(`/domains/${domain.id}/sending`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: ["resend:TXT:resend._domainkey"] }),
    });
    expect(retried.status).toBe(200);
    expect(await retried.json()).toMatchObject({ sendingRequested: true, sending: { status: "pending" } });
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "resend._domainkey.example.com", content: "p=resend-dkim" })]),
    );
  });

  it("writes the records of a Resend domain it reuses", async () => {
    seedResendDomain({ name: "example.com", region: "us-east-1" });
    const domain = await addSendingDomain();

    const plan = (await (await call(`/domains/${domain.id}/setup-plan`)).json()) as { changes: { id: string; action: string }[] };
    expect(plan.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "resend:TXT:resend._domainkey", action: "create" })]),
    );

    const res = await apply(domain.id);

    expect(res.status).toBe(200);
    expect(resendSnapshot()).toHaveLength(1);
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "TXT", name: "resend._domainkey.example.com", content: "p=resend-dkim" }),
        expect.objectContaining({ type: "MX", name: "send.example.com", content: "feedback-smtp.us-east-1.amazonses.com" }),
        expect.objectContaining({ type: "TXT", name: "send.example.com", content: "v=spf1 include:amazonses.com ~all" }),
        expect.objectContaining({ type: "CNAME", name: "links.example.com", content: "links1.resend-dns.com" }),
      ]),
    );
  });

  it("asks before replacing a record already at send or resend._domainkey", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    seedDns("zone-example-com", [
      { type: "TXT", name: "resend._domainkey.example.com", content: "p=someone-else" },
    ]);
    const created = await postDomain({ zoneId: "zone-example-com", sending: true });
    const domain = (await created.json()) as { id: string };

    const plan = (await (await call(`/domains/${domain.id}/setup-plan`)).json()) as {
      changes: { id: string; action: string; requiresConfirmation: boolean; record?: { content: string } }[];
    };
    const conflict = plan.changes.find((change) => change.id === "resend:TXT:resend._domainkey");
    expect(conflict).toMatchObject({ action: "change", requiresConfirmation: true, record: { content: "p=someone-else" } });

    const refused = await apply(domain.id);
    expect(refused.status).toBe(409);
    expect(resendSnapshot()).toEqual([]);
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(
      expect.arrayContaining([expect.objectContaining({ content: "p=someone-else" })]),
    );

    const applied = await apply(domain.id, ["resend:TXT:resend._domainkey"]);
    expect(applied.status).toBe(200);
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "TXT", name: "resend._domainkey.example.com", content: "p=resend-dkim" })]),
    );
  });

  it.each([
    ["not_started", "pending"],
    ["pending", "pending"],
    ["partially_verified", "pending"],
    ["temporary_failure", "pending"],
    ["verified", "active"],
    ["failed", "failed"],
    ["partially_failed", "failed"],
  ])("maps Resend status %s to %s", async (resendStatus, status) => {
    const domain = await addSendingDomain();
    await apply(domain.id);
    setResendDomain("example.com", { status: resendStatus, reason: status === "failed" ? "DKIM not found" : null });

    const res = await call(`/domains/${domain.id}`);
    expect(await res.json()).toMatchObject({
      sending: {
        status,
        ...(status === "failed" ? { error: "DKIM not found" } : {}),
        records: expect.arrayContaining([expect.objectContaining({ name: "send", type: "MX" })]),
      },
    });
  });

  it("finishes Receiving when Resend refuses, and retries Sending later", async () => {
    failNextResendCreate("You have reached your domain limit.");
    const domain = await addSendingDomain();

    const res = await apply(domain.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      receiving: { status: "active" },
      sending: { status: "not_set_up", error: "You have reached your domain limit." },
    });

    const retried = await call(`/domains/${domain.id}/sending`, { method: "POST" });
    expect(retried.status).toBe(200);
    expect(await retried.json()).toMatchObject({ sending: { status: "pending", error: null } });
    expect(resendSnapshot()).toHaveLength(1);
  });

  it("names a missing Resend key only when Sending was requested", async () => {
    seedZones([
      { id: "zone-example-com", name: "example.com" },
      { id: "zone-example-org", name: "example.org" },
    ]);
    const receiveOnly = (await (await postDomain({ zoneId: "zone-example-com", sending: false })).json()) as { id: string };
    const token = await signToken();
    const withoutSending = await worker.fetch(
      new Request(`http://example.com/api/domains/${receiveOnly.id}/setup`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ confirm: [] }),
      }),
      { ...env, RESEND_API_KEY: "" },
      createExecutionContext(),
    );
    expect(withoutSending.status).toBe(200);

    const withSending = (await (await postDomain({ zoneId: "zone-example-org", sending: true })).json()) as { id: string };
    const refused = await worker.fetch(
      new Request(`http://example.com/api/domains/${withSending.id}/setup`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ confirm: [] }),
      }),
      { ...env, RESEND_API_KEY: "" },
      createExecutionContext(),
    );
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ error: "instance_misconfigured", settings: ["RESEND_API_KEY"] });

    const badRegion = await worker.fetch(
      new Request(`http://example.com/api/domains/${withSending.id}/setup-plan`, {
        headers: { authorization: `Bearer ${token}` },
      }),
      { ...env, RESEND_REGION: "mars" },
      createExecutionContext(),
    );
    expect(badRegion.status).toBe(503);
    expect(await badRegion.json()).toEqual({ error: "instance_misconfigured", settings: ["RESEND_REGION"] });
  });

  it("changes nothing when Sending is applied again", async () => {
    const domain = await addSendingDomain();
    expect((await apply(domain.id)).status).toBe(200);
    const before = resendSnapshot();
    const records = zoneSnapshot("zone-example-com")?.records;

    const again = await apply(domain.id);
    expect(again.status).toBe(200);
    expect(resendSnapshot()).toEqual(before.map((item) => ({ ...item, verifyCalls: item.verifyCalls + 1 })));
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(records);
  });
});
