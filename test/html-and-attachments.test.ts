import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "./fixtures/html.eml?raw";
import plain from "./fixtures/plain.eml?raw";
import { addAddress, addDomains, call, json, resetBucket, resetDatabase } from "./support/api";
import { resetFakeCloudflare } from "./support/fake-cloudflare";
import { resetFakeResend } from "./support/fake-resend";
import { bucketKeys, deliver } from "./support/inbound";
import { stubNeonAuthJwks } from "./support/neon-auth";

type Attachment = { id: string; filename: string; contentType: string; size: number; inline: boolean };
type Detail = { id: string; hasHtml: boolean; hasAttachments: boolean; text: string; attachments: Attachment[] };

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  await resetDatabase();
  await resetBucket();
  const domains = await addDomains("example.com");
  await addAddress(domains["example.com"]!, "contact");
});

afterEach(() => vi.restoreAllMocks());

async function receiveOne(raw: string): Promise<Detail> {
  expect(await deliver(raw, { to: "contact@example.com" })).toMatchObject({ rejected: null, threw: null });
  const listed = await json<{ messages: { id: string; hasAttachments: boolean }[] }>("/messages");
  expect(listed.messages).toHaveLength(1);
  return json<Detail>(`/messages/${listed.messages[0]!.id}`);
}

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

describe("HTML bodies and Attachments", () => {
  it("stores the HTML body and every Attachment, inline parts included, in R2", async () => {
    const message = await receiveOne(html);

    expect(message).toMatchObject({ hasHtml: true, hasAttachments: true });
    expect(message.text).toContain("Monthly newsletter.");
    expect(message.attachments).toEqual(
      expect.arrayContaining([
        { id: expect.any(String), filename: "report.pdf", contentType: "application/pdf", size: 39, inline: false },
        { id: expect.any(String), filename: "logo.png", contentType: "image/png", size: 70, inline: true },
      ]),
    );
    expect((await bucketKeys()).sort()).toHaveLength(4);
    expect(await bucketKeys()).toEqual(expect.arrayContaining([expect.stringMatching(/body\.html$/), expect.stringMatching(/raw\.eml$/)]));
  });

  it("serves the HTML sanitised, with remote resources blocked", async () => {
    const message = await receiveOne(html);
    const logo = message.attachments.find((attachment) => attachment.inline)!;

    const { html: body } = await json<{ html: string }>(`/messages/${message.id}/html`);

    expect(body).toContain("Monthly newsletter");
    expect(body).toContain('href="https://example.org/read-more"');
    expect(body).toContain(`src="/api/messages/${message.id}/attachments/${logo.id}/inline"`);
    for (const forbidden of [
      "<script",
      "alert(",
      "onclick",
      "onload",
      "javascript:",
      "<form",
      "<input",
      "<button",
      "<iframe",
      "<object",
      "<link",
      "<meta",
      "<base",
      "<svg",
      "@import",
      "evil.example",
      "tracker.example.net",
    ]) {
      expect(body, forbidden).not.toContain(forbidden);
    }
  });

  it("blocks remote content hidden in raw-text elements, CSS escapes and image-set", async () => {
    const raw = [
      "From: Alice <alice@example.org>",
      "To: contact@example.com",
      "Subject: Sneaky",
      "MIME-Version: 1.0",
      "Content-Type: text/html; charset=utf-8",
      "",
      '<noscript><meta http-equiv="refresh" content="0;url=https://tracker.example.net/a"><img src="https://tracker.example.net/b"></noscript>',
      '<noframes><img src="https://tracker.example.net/c"></noframes><xmp><img src="https://tracker.example.net/d"></xmp><noembed>x</noembed>',
      '<div style="background: u\\72 l(https://tracker.example.net/e)">escaped</div>',
      '<div style="background-image: image-set(&quot;https://tracker.example.net/f&quot; 1x)">set</div>',
      "<p>visible</p>",
      "",
    ].join("\r\n");
    const message = await receiveOne(raw);

    const { html: body } = await json<{ html: string }>(`/messages/${message.id}/html`);

    expect(body).toContain("visible");
    expect(body).not.toContain("tracker.example.net");
    expect(body).not.toContain("refresh");
  });

  it("keeps remote images when asked to load them, and still removes active content", async () => {
    const message = await receiveOne(html);

    const { html: body } = await json<{ html: string }>(`/messages/${message.id}/html?images=1`);

    expect(body).toContain('src="https://tracker.example.net/pixel.gif"');
    expect(body).toContain("https://tracker.example.net/bg.png");
    expect(body).not.toContain("<script");
    expect(body).not.toContain("onclick");
    expect(body).not.toContain("evil.example");
  });

  it("serves an inline part for the HTML frame, only to the signed-in Owner", async () => {
    const message = await receiveOne(html);
    const logo = message.attachments.find((attachment) => attachment.inline)!;
    const path = `/messages/${message.id}/attachments/${logo.id}/inline`;

    const res = await call(path);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-disposition")).toMatch(/^inline/);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    expect((await exports.default.fetch(`http://example.com/api${path}`)).status).toBe(401);
  });

  it("downloads an Attachment with its type and name, only to the signed-in Owner", async () => {
    const message = await receiveOne(html);
    const report = message.attachments.find((attachment) => attachment.filename === "report.pdf")!;
    const path = `/messages/${message.id}/attachments/${report.id}`;

    const res = await call(path);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="report\.pdf"/);
    expect(await res.text()).toBe("%PDF-1.4\n% Mail Router test attachment\n");
    expect((await exports.default.fetch(`http://example.com/api${path}`)).status).toBe(401);
  });

  it("has no HTML body for a plain-text Message, which shows its text instead", async () => {
    const message = await receiveOne(plain);

    expect(message).toMatchObject({ hasHtml: false, hasAttachments: false, attachments: [] });
    expect((await call(`/messages/${message.id}/html`)).status).toBe(404);
  });

  it("does not serve another Message's Attachment", async () => {
    const message = await receiveOne(html);
    const report = message.attachments.find((attachment) => attachment.filename === "report.pdf")!;

    expect((await call(`/messages/${crypto.randomUUID()}/attachments/${report.id}`)).status).toBe(404);
  });

  it("stores a Message close to the 25 MiB limit with its Attachment complete", async () => {
    const size = 17 * 1024 * 1024 + 123;
    const content = new Uint8Array(size);
    for (let offset = 0; offset < size; offset += 65536) {
      crypto.getRandomValues(content.subarray(offset, Math.min(offset + 65536, size)));
    }
    let binary = "";
    for (let offset = 0; offset < size; offset += 32768) {
      binary += String.fromCharCode(...content.subarray(offset, offset + 32768));
    }
    const encoded = btoa(binary).replace(/.{76}/g, "$&\r\n");
    const raw = [
      "From: Alice <alice@example.org>",
      "To: contact@example.com",
      "Subject: Big file",
      "Message-ID: <big@example.org>",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="b"',
      "",
      "--b",
      "Content-Type: text/plain",
      "",
      "See attached.",
      "--b",
      "Content-Type: application/octet-stream",
      "Content-Transfer-Encoding: base64",
      'Content-Disposition: attachment; filename="big.bin"',
      "",
      encoded,
      "--b--",
      "",
    ].join("\r\n");
    expect(raw.length).toBeGreaterThan(23 * 1024 * 1024);
    expect(raw.length).toBeLessThan(25 * 1024 * 1024);

    const message = await receiveOne(raw);

    const big = message.attachments.find((attachment) => attachment.filename === "big.bin")!;
    expect(big.size).toBe(size);
    const stored = await env.MAIL_BUCKET.get((await bucketKeys()).find((key) => key.includes("/attachments/"))!);
    expect(new Uint8Array(await stored!.arrayBuffer())).toEqual(content);
  }, 60_000);
});
