import type { Db } from "../db/client";
import { insertMessage, type NewAttachment } from "../db/messages";
import type { ParsedEmail } from "./parse";

/** Where a Domain's files live in R2. Removing the Domain deletes everything under it. */
export function domainPrefix(domainId: string): string {
  return `domains/${domainId}/`;
}

export function messagePrefix(domainId: string, messageId: string): string {
  return `${domainPrefix(domainId)}messages/${messageId}/`;
}

export type StoreInput = {
  domainId: string;
  /** Null for an Unmatched message. */
  addressId: string | null;
  recipient: string;
  localPart: string;
  raw: Uint8Array;
  parsed: ParsedEmail;
};

export type Stored = { status: "stored"; id: string } | { status: "duplicate" };

/**
 * Saves one recipient's copy of an inbound email: the raw email, HTML body and Attachments to R2
 * first, then the Message row, so a row never points at missing files. A duplicate removes the
 * files it just wrote.
 */
export async function storeMessage(db: Db, bucket: R2Bucket, input: StoreInput): Promise<Stored> {
  const id = crypto.randomUUID();
  const prefix = messagePrefix(input.domainId, id);
  const { parsed } = input;
  const rawKey = `${prefix}raw.eml`;
  const htmlKey = parsed.html === null ? null : `${prefix}body.html`;
  const attachments: (NewAttachment & { content: Uint8Array })[] = parsed.attachments.map((attachment) => {
    const attachmentId = crypto.randomUUID();
    return {
      id: attachmentId,
      filename: attachment.filename,
      contentType: attachment.contentType,
      size: attachment.content.byteLength,
      contentId: attachment.contentId,
      inline: attachment.inline,
      r2Key: `${prefix}attachments/${attachmentId}`,
      content: attachment.content,
    };
  });
  const keys = [rawKey, ...(htmlKey ? [htmlKey] : []), ...attachments.map((attachment) => attachment.r2Key)];

  await bucket.put(rawKey, input.raw, { httpMetadata: { contentType: "message/rfc822" } });
  if (htmlKey && parsed.html !== null) {
    await bucket.put(htmlKey, parsed.html, { httpMetadata: { contentType: "text/html; charset=utf-8" } });
  }
  for (const attachment of attachments) {
    await bucket.put(attachment.r2Key, attachment.content, { httpMetadata: { contentType: attachment.contentType } });
  }

  const status = await insertMessage(
    db,
    {
      id,
      domainId: input.domainId,
      addressId: input.addressId,
      recipient: input.recipient,
      recipientLocalPart: input.localPart,
      unmatched: input.addressId === null,
      messageIdHeader: parsed.messageId,
      inReplyTo: parsed.inReplyTo,
      references: parsed.references,
      fromAddress: parsed.from.address,
      fromName: parsed.from.name,
      to: parsed.to,
      cc: parsed.cc,
      replyTo: parsed.replyTo,
      subject: parsed.subject,
      sentAt: parsed.sentAt,
      textBody: parsed.text,
      snippet: parsed.snippet,
      hasHtml: htmlKey !== null,
      rawSize: input.raw.byteLength,
      rawKey,
      htmlKey,
      spf: parsed.authentication.spf,
      dkim: parsed.authentication.dkim,
      dmarc: parsed.authentication.dmarc,
    },
    attachments.map(({ content: _content, ...row }) => row),
  );
  if (status === "duplicate") {
    // Leftover files are harmless (Domain removal deletes them); failing here would forward a duplicate.
    await bucket.delete(keys).catch((error: unknown) => console.error("Duplicate's files could not be removed.", error));
    return { status };
  }
  return { status, id };
}
