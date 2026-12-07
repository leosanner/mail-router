import { Hono } from "hono";
import type { MessageDetail, MessageListResponse, MessageSummary } from "../../shared/api-types";
import {
  decodeCursor,
  findMessage,
  listAttachments,
  listForwards,
  listMessages,
  type MessageRow,
} from "../db/messages";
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

export const messagesApi = new Hono<AppEnv>();

messagesApi.get("/messages", database, async (c) => {
  const cursorParam = c.req.query("cursor");
  const cursor = cursorParam ? decodeCursor(cursorParam) : null;
  if (cursorParam && !cursor) return c.json({ error: "invalid_request" }, 400);
  const limitParam = Number(c.req.query("limit") ?? PAGE_SIZE);
  const limit = Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 100) : PAGE_SIZE;
  const page = await listMessages(c.get("db"), { unmatched: false, archived: false }, cursor, limit);
  const body: MessageListResponse = { messages: page.rows.map(presentSummary), nextCursor: page.nextCursor };
  return c.json(body);
});

messagesApi.get("/messages/:id", database, async (c) => {
  const db = c.get("db");
  const row = await findMessage(db, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  const [attachments, forwards] = await Promise.all([listAttachments(db, row.id), listForwards(db, row.id)]);
  const body: MessageDetail = {
    ...presentSummary(row),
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
