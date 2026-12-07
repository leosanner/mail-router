import PostalMime, { type Address, type Email } from "postal-mime";
import type { MailboxJson } from "../db/schema";
import { authenticationResults } from "./authentication-results";

/** A file that came with the email, decoded. */
export type ParsedAttachment = {
  filename: string;
  contentType: string;
  content: Uint8Array;
  /** Without angle brackets, as `cid:` references name it. */
  contentId: string | null;
  inline: boolean;
};

/** What Mail Router keeps of an inbound email, besides the raw bytes. */
export type ParsedEmail = {
  messageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  from: MailboxJson;
  to: MailboxJson[];
  cc: MailboxJson[];
  replyTo: MailboxJson[];
  subject: string;
  sentAt: Date | null;
  /** The plain-text body, or text derived from the HTML body when there is none. */
  text: string;
  html: string | null;
  snippet: string;
  attachments: ParsedAttachment[];
  authentication: AuthenticationResults;
};

/** SPF, DKIM and DMARC result words, or null when unavailable. */
export type AuthenticationResults = { spf: string | null; dkim: string | null; dmarc: string | null };

const SNIPPET_LENGTH = 160;

function mailboxes(addresses: Address[] | undefined): MailboxJson[] {
  return (addresses ?? []).flatMap((entry) =>
    entry.group ? entry.group.map(({ address, name }) => ({ address, name })) : [{ address: entry.address, name: entry.name }],
  );
}

function optional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function sentAt(email: Email): Date | null {
  if (!email.date) return null;
  const date = new Date(email.date);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** A rough plain-text rendering of an HTML body, for search and snippets only. */
function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

export function snippetOf(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length <= SNIPPET_LENGTH ? collapsed : `${collapsed.slice(0, SNIPPET_LENGTH - 1).trimEnd()}…`;
}

function bytes(content: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (typeof content === "string") return new TextEncoder().encode(content);
  return content instanceof Uint8Array ? content : new Uint8Array(content);
}

export async function parseEmail(raw: Uint8Array): Promise<ParsedEmail> {
  const email = await PostalMime.parse(raw, { attachmentEncoding: "arraybuffer" });
  const from = email.from ? mailboxes([email.from])[0] : undefined;
  const html = email.html?.trim() ? email.html : null;
  const text = email.text?.trim() ? email.text.trim() : html ? htmlToText(html) : "";
  return {
    messageId: optional(email.messageId),
    inReplyTo: optional(email.inReplyTo),
    references: optional(email.references),
    from: from ?? { address: "", name: "" },
    to: mailboxes(email.to),
    cc: mailboxes(email.cc),
    replyTo: mailboxes(email.replyTo),
    subject: email.subject?.trim() ?? "",
    sentAt: sentAt(email),
    text,
    html,
    snippet: snippetOf(text),
    authentication: authenticationResults(email.headers),
    attachments: email.attachments.map((attachment) => {
      const contentId = attachment.contentId?.replace(/^<|>$/g, "").trim() || null;
      return {
        filename: attachment.filename?.trim() || "attachment",
        contentType: attachment.mimeType || "application/octet-stream",
        content: bytes(attachment.content),
        contentId,
        inline: attachment.disposition === "inline" || (attachment.related === true && contentId !== null),
      };
    }),
  };
}

/** What is kept when the email cannot be parsed at all: the raw email, and nothing derived from it. */
export function unparsedEmail(): ParsedEmail {
  return {
    messageId: null,
    inReplyTo: null,
    references: null,
    from: { address: "", name: "" },
    to: [],
    cc: [],
    replyTo: [],
    subject: "",
    sentAt: null,
    text: "",
    html: null,
    snippet: "",
    attachments: [],
    authentication: { spf: null, dkim: null, dmarc: null },
  };
}
