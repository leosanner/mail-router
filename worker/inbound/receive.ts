import { normalizeLocalPart } from "../addresses/local-part";
import { findAddressByLocalPart } from "../db/addresses";
import { createDb } from "../db/client";
import { findDomainByName } from "../db/domains";
import { listAddressDestinationEmails } from "../db/forwarding-destinations";
import { recordForwards, type ForwardRow } from "../db/messages";
import type { Bindings } from "../env";
import { parseEmail, unparsedEmail, type ParsedEmail } from "./parse";
import { storeMessage, type Stored } from "./store";

export const UNKNOWN_DOMAIN = "This domain does not receive mail here.";
export const UNKNOWN_ADDRESS = "This address does not exist.";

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

type ForwardOutcome = { destination: string; outcome: ForwardRow["outcome"]; reason: string | null };

/**
 * Mail Router does not ask Cloudflare which destinations are verified before each delivery:
 * that would add API calls (and a dependency on the API token) to every email. It calls
 * `forward()` and reads Cloudflare's refusal instead; a refusal that names verification is
 * recorded as a skipped, unverified destination, any other one as a failure.
 */
function failedForward(destination: string, error: unknown): ForwardOutcome {
  const reason = error instanceof Error ? error.message : String(error);
  const unverified = /verif/i.test(reason);
  return { destination, outcome: unverified ? "skipped_unverified" : "failed", reason };
}

async function forwardAll(message: ForwardableEmailMessage, destinations: string[]): Promise<ForwardOutcome[]> {
  const outcomes: ForwardOutcome[] = [];
  for (const destination of destinations) {
    try {
      await message.forward(destination);
      outcomes.push({ destination, outcome: "forwarded", reason: null });
    } catch (error) {
      outcomes.push(failedForward(destination, error));
    }
  }
  return outcomes;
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
  if (!address && domain.rejectUnmatched) {
    message.setReject(UNKNOWN_ADDRESS);
    return;
  }

  let stored: Stored | null = null;
  let storeError: unknown = null;
  try {
    stored = await storeMessage(db, env.MAIL_BUCKET, {
      domainId: domain.id,
      addressId: address?.id ?? null,
      recipient,
      localPart,
      raw,
      parsed: await parse(raw),
    });
  } catch (error) {
    storeError = error;
    console.error("Inbound Message could not be saved; forwarding it anyway.", error);
  }
  if (stored?.status === "duplicate") return;
  if (!address) {
    if (storeError) throw storeError;
    return;
  }

  let destinations: string[];
  try {
    destinations = await listAddressDestinationEmails(db, address.id);
  } catch (error) {
    if (storeError) throw error;
    console.error("Forwarding destinations could not be read; the Message is saved but not forwarded.", error);
    return;
  }

  const outcomes = await forwardAll(message, destinations);
  if (stored) {
    try {
      await recordForwards(db, stored.id, outcomes);
    } catch (error) {
      console.error("Forward outcomes could not be recorded.", error);
    }
    return;
  }
  if (!outcomes.some((outcome) => outcome.outcome === "forwarded")) throw storeError;
}
