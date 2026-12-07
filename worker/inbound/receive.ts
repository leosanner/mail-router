import { normalizeLocalPart } from "../addresses/local-part";
import { findAddressByLocalPart } from "../db/addresses";
import { createDb } from "../db/client";
import { findDomainByName } from "../db/domains";
import type { Bindings } from "../env";
import { parseEmail, unparsedEmail, type ParsedEmail } from "./parse";
import { storeMessage } from "./store";

export const UNKNOWN_DOMAIN = "This domain does not receive mail here.";

async function readRaw(message: ForwardableEmailMessage): Promise<Uint8Array> {
  return new Uint8Array(await new Response(message.raw).arrayBuffer());
}

async function parse(raw: Uint8Array): Promise<ParsedEmail> {
  try {
    return await parseEmail(raw);
  } catch (error) {
    console.error("Inbound email could not be parsed; keeping the raw email only.", error);
    return unparsedEmail();
  }
}

/**
 * Cloudflare calls this once per envelope recipient (ADR-0007). It resolves the recipient to a
 * Domain and Address, saves the Message, then forwards it. `setReject` is a deliberate,
 * permanent refusal; a thrown error is a temporary failure the sender retries (ADR-0008).
 */
export async function receive(message: ForwardableEmailMessage, env: Bindings): Promise<void> {
  const raw = await readRaw(message);
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error("Instance misconfigured: DATABASE_URL is not set.");
  const db = createDb(databaseUrl);

  const recipient = message.to.trim().toLowerCase();
  const at = recipient.lastIndexOf("@");
  const rawLocalPart = recipient.slice(0, at);
  const domain = await findDomainByName(db, recipient.slice(at + 1));
  if (at < 1 || !domain) {
    message.setReject(UNKNOWN_DOMAIN);
    return;
  }

  const localPart = normalizeLocalPart(rawLocalPart) ?? rawLocalPart;
  const address = await findAddressByLocalPart(db, domain.id, localPart);

  await storeMessage(db, env.MAIL_BUCKET, {
    domainId: domain.id,
    addressId: address?.id ?? null,
    recipient,
    localPart,
    raw,
    parsed: await parse(raw),
  });
}
