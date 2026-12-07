import { Hono } from "hono";
import type { InboxNavigation, MessageDetail, MessageHtml, MessageListResponse, MessageSummary } from "../../shared/api-types";
import { listAllAddresses } from "../db/addresses";
import { listDomains } from "../db/domains";
import {
  decodeCursor,
  findAttachment,
  findMessage,
  listAttachments,
  listForwards,
  listMessages,
  markRead,
  unreadCounts,
  updateMessages,
  type MessageFilters,
  type MessageRow,
} from "../db/messages";
import { sanitizeHtml } from "../messages/sanitize-html";
import { database, type AppEnv } from "./context";

const PAGE_SIZE = 50;

type SummaryRow = Pick<
  MessageRow,
  | "id"
  | "domainId"
  | "addressId"
  | "recipient"
  | "unmatched"
  | "fromAddress"
  | "fromName"
  | "subject"
  | "snippet"
  | "sentAt"
  | "receivedAt"
  | "hasAttachments"
  | "read"
  | "archived"
>;

function presentSummary(row: SummaryRow): MessageSummary {
  return {
    id: row.id,
    domainId: row.domainId,
    addressId: row.addressId,
    recipient: row.recipient,
    unmatched: row.unmatched,
    from: { address: row.fromAddress, name: row.fromName },
    subject: row.subject,
    snippet: row.snippet,
    sentAt: row.sentAt?.toISOString() ?? null,
    receivedAt: row.receivedAt.toISOString(),
    hasAttachments: row.hasAttachments,
    read: row.read,
    archived: row.archived,
  };
}

/**
 * The list's query string: `view=unmatched` for Unmatched messages (default: the inbox),
 * `domain`, `address`, `unread=1`, `archived=1` (default: not Archived) and `q` to search.
 */
function filtersFrom(query: (name: string) => string | undefined): MessageFilters {
  const text = (name: string) => query(name)?.trim() || undefined;
  return {
    unmatched: query("view") === "unmatched",
    domainId: text("domain"),
    addressId: text("address"),
    unread: query("unread") === "1",
    archived: query("archived") === "1",
    search: text("q"),
  };
}

export const messagesApi = new Hono<AppEnv>();

messagesApi.get("/messages", database, async (c) => {
  const cursorParam = c.req.query("cursor");
  const cursor = cursorParam ? decodeCursor(cursorParam) : null;
  if (cursorParam && !cursor) return c.json({ error: "invalid_request" }, 400);
  const limitParam = Number(c.req.query("limit") ?? PAGE_SIZE);
  const limit = Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 100) : PAGE_SIZE;
  const page = await listMessages(c.get("db"), filtersFrom((name) => c.req.query(name)), cursor, limit);
  const body: MessageListResponse = { messages: page.rows.map(presentSummary), nextCursor: page.nextCursor };
  return c.json(body);
});

messagesApi.get("/messages/:id", database, async (c) => {
  const db = c.get("db");
  const row = await findMessage(db, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  const [attachments, forwards] = await Promise.all([
    listAttachments(db, row.id),
    listForwards(db, row.id),
    row.read ? null : markRead(db, row.id),
  ]);
  const body: MessageDetail = {
    ...presentSummary({ ...row, read: true }),
    to: row.to,
    cc: row.cc,
    replyTo: row.replyTo,
    messageId: row.messageIdHeader,
    inReplyTo: row.inReplyTo,
    references: row.references,
    text: row.textBody,
    hasHtml: row.hasHtml,
    authentication: { spf: row.spf, dkim: row.dkim, dmarc: row.dmarc },
    attachments: attachments.map((attachment) => ({
      id: attachment.id,
      filename: attachment.filename,
      contentType: attachment.contentType,
      size: attachment.size,
      inline: attachment.inline,
    })),
    forwards: forwards.map((forward) => ({
      destination: forward.destination,
      outcome: forward.outcome,
      reason: forward.reason,
    })),
  };
  return c.json(body);
});

const MAX_BULK = 500;

messagesApi.patch("/messages", database, async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  if (typeof body !== "object" || body === null) return c.json({ error: "invalid_request" }, 400);
  const { ids, read, archived } = body as { ids?: unknown; read?: unknown; archived?: unknown };
  const validIds =
    Array.isArray(ids) && ids.length > 0 && ids.length <= MAX_BULK && ids.every((id) => typeof id === "string");
  const validState =
    (read !== undefined || archived !== undefined) &&
    (read === undefined || typeof read === "boolean") &&
    (archived === undefined || typeof archived === "boolean");
  if (!validIds || !validState) return c.json({ error: "invalid_request" }, 400);
  const updated = await updateMessages(c.get("db"), [...new Set(ids as string[])], {
    ...(read === undefined ? {} : { read: read as boolean }),
    ...(archived === undefined ? {} : { archived: archived as boolean }),
  });
  return c.json({ updated });
});

messagesApi.get("/inbox-navigation", database, async (c) => {
  const db = c.get("db");
  const [domains, addresses, counts] = await Promise.all([listDomains(db), listAllAddresses(db), unreadCounts(db)]);
  const body: InboxNavigation = {
    domains: domains.map((domain) => ({
      id: domain.id,
      name: domain.name,
      unmatchedUnread: counts.unmatchedByDomain.get(domain.id) ?? 0,
      addresses: addresses
        .filter((address) => address.domainId === domain.id)
        .map((address) => ({
          id: address.id,
          localPart: address.localPart,
          displayName: address.displayName,
          unread: counts.byAddress.get(address.id) ?? 0,
        })),
    })),
  };
  return c.json(body);
});

/** Where the HTML frame loads a Message's inline (`cid:`) part from. */
export function inlinePartPath(messageId: string, attachmentId: string): string {
  return `/api/messages/${messageId}/attachments/${attachmentId}/inline`;
}

messagesApi.get("/messages/:id/html", database, async (c) => {
  const db = c.get("db");
  const row = await findMessage(db, c.req.param("id"));
  if (!row?.htmlKey) return c.json({ error: "not_found" }, 404);
  const [object, attachments] = await Promise.all([c.env.MAIL_BUCKET.get(row.htmlKey), listAttachments(db, row.id)]);
  if (!object) return c.json({ error: "not_found" }, 404);
  const byContentId = new Map(
    attachments.filter((attachment) => attachment.contentId).map((attachment) => [attachment.contentId!.toLowerCase(), attachment.id]),
  );
  const body: MessageHtml = {
    html: await sanitizeHtml(await object.text(), {
      loadRemote: c.req.query("images") === "1",
      resolveCid: (contentId) => {
        const attachmentId = byContentId.get(contentId.toLowerCase());
        return attachmentId ? inlinePartPath(row.id, attachmentId) : null;
      },
    }),
  };
  return c.json(body);
});

/** `filename="..."` for plain names, plus RFC 5987 `filename*` so any name survives. */
function dispositionFilename(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

async function serveAttachment(c: import("hono").Context<AppEnv>, disposition: "attachment" | "inline") {
  const attachment = await findAttachment(c.get("db"), c.req.param("id") ?? "", c.req.param("attachmentId") ?? "");
  if (!attachment) return c.json({ error: "not_found" }, 404);
  const object = await c.env.MAIL_BUCKET.get(attachment.r2Key);
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, {
    headers: {
      "content-type": attachment.contentType,
      "content-length": String(object.size),
      "content-disposition": `${disposition}; ${dispositionFilename(attachment.filename)}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
    },
  });
}

messagesApi.get("/messages/:id/attachments/:attachmentId", database, (c) => serveAttachment(c, "attachment"));
messagesApi.get("/messages/:id/attachments/:attachmentId/inline", database, (c) => serveAttachment(c, "inline"));
