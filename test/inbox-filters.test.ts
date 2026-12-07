import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAddress, addDomains, json, resetBucket, resetDatabase } from "./support/api";
import { email, sleep } from "./support/emails";
import { resetFakeCloudflare } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { deliver } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Listed = { messages: { id: string; subject: string }[]; nextCursor: string | null };

let ids: { com: string; net: string; contact: string; sales: string; info: string };

async function subjects(query: string): Promise<string[]> {
  return (await json<Listed>(`/messages?${query}`)).messages.map((message) => message.subject);
}

async function receive(to: string, subject: string, options: { from?: string; text?: string } = {}) {
  expect((await deliver(email({ to, subject, ...options }), { to })).threw).toBeNull();
  await sleep(3);
}

beforeAll(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  await resetDatabase();
  await resetBucket();
  const domains = await addDomains("example.com", "example.net");
  ids = {
    com: domains["example.com"]!,
    net: domains["example.net"]!,
    contact: await addAddress(domains["example.com"]!, "contact"),
    sales: await addAddress(domains["example.com"]!, "sales"),
    info: await addAddress(domains["example.net"]!, "info"),
  };
  await receive("contact@example.com", "Invoice March", { from: "Billing Team <billing@vendor.example>", text: "Your invoice total is due." });
  await receive("contact@example.com", "Lunch", { from: "Carol <carol@example.org>", text: "Pizza on Friday?" });
  await receive("sales@example.com", "Quote request", { from: "Dave <dave@example.org>", text: "Please send an invoice estimate." });
  await receive("info@example.net", "Newsletter", { from: "News <news@example.org>", text: "Monthly roundup." });
  await receive("stray@example.com", "Lost invoice", { from: "Eve <eve@example.org>", text: "Where does this go?" });
  await receive("stray@example.net", "Wrong door", { from: "Frank <frank@example.org>", text: "Hello?" });
  vi.restoreAllMocks();
});

beforeEach(() => stubNeonAuthJwks());
afterEach(() => vi.restoreAllMocks());

describe("inbox filters", () => {
  it("filters by Domain", async () => {
    expect(await subjects(`domain=${ids.com}`)).toEqual(["Quote request", "Lunch", "Invoice March"]);
    expect(await subjects(`domain=${ids.net}`)).toEqual(["Newsletter"]);
  });

  it("filters by Address", async () => {
    expect(await subjects(`address=${ids.contact}`)).toEqual(["Lunch", "Invoice March"]);
  });

  it("filters to unread Messages", async () => {
    const lunch = (await json<Listed>(`/messages?address=${ids.contact}`)).messages.find((message) => message.subject === "Lunch")!;
    await json(`/messages/${lunch.id}`);
    expect(await subjects(`unread=1&address=${ids.contact}`)).toEqual(["Invoice March"]);
    await json("/messages", { method: "PATCH", body: JSON.stringify({ ids: [lunch.id], read: false }) });
  });

  it("filters the Unmatched view by Domain", async () => {
    expect(await subjects("view=unmatched")).toEqual(["Wrong door", "Lost invoice"]);
    expect(await subjects(`view=unmatched&domain=${ids.net}`)).toEqual(["Wrong door"]);
  });
});

describe("search", () => {
  it("finds Messages by subject, sender name, sender address and body text", async () => {
    expect(await subjects("q=newsletter")).toEqual(["Newsletter"]);
    expect(await subjects("q=Carol")).toEqual(["Lunch"]);
    expect(await subjects("q=billing%40vendor.example")).toEqual(["Invoice March"]);
    expect(await subjects("q=vendor")).toEqual(["Invoice March"]);
    expect(await subjects("q=pizza")).toEqual(["Lunch"]);
  });

  it("matches word prefixes and every word given", async () => {
    expect(await subjects("q=invo")).toEqual(["Quote request", "Invoice March"]);
    expect(await subjects("q=invoice%20estimate")).toEqual(["Quote request"]);
  });

  it("combines with the filters and the Unmatched view", async () => {
    expect(await subjects(`q=invoice&address=${ids.contact}`)).toEqual(["Invoice March"]);
    expect(await subjects("q=invoice&view=unmatched")).toEqual(["Lost invoice"]);
    expect(await subjects(`q=invoice&domain=${ids.net}`)).toEqual([]);
  });

  it("combines with Archived Messages", async () => {
    const quote = (await json<Listed>("/messages?q=quote")).messages[0]!;
    await json("/messages", { method: "PATCH", body: JSON.stringify({ ids: [quote.id], archived: true }) });

    expect(await subjects("q=invoice")).toEqual(["Invoice March"]);
    expect(await subjects("q=invoice&archived=1")).toEqual(["Quote request"]);

    await json("/messages", { method: "PATCH", body: JSON.stringify({ ids: [quote.id], archived: false }) });
  });

  it("pages through search results", async () => {
    const page1 = await json<Listed>("/messages?q=invoice&limit=1");
    expect(page1.messages.map((message) => message.subject)).toEqual(["Quote request"]);
    const page2 = await json<Listed>(`/messages?q=invoice&limit=1&cursor=${page1.nextCursor}`);
    expect(page2.messages.map((message) => message.subject)).toEqual(["Invoice March"]);
    expect(page2.nextCursor).toBeNull();
  });

  it("returns nothing, not everything, for a search with no match", async () => {
    expect(await subjects("q=zebra")).toEqual([]);
  });
});
