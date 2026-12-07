# A failed save never blocks forwarding

The inbound handler saves a Message first and then forwards it (ADR-0007), but the two outcomes are not tied together. If the save fails and at least one Forwarding destination got a copy, the handler accepts the mail anyway. If it can neither save nor forward, it throws, so Cloudflare answers with a temporary failure and the sending server retries later. Forwarding exists so a copy reaches the Owner even when Mail Router is broken, and throwing after a successful forward would make the sender retry and deliver that copy twice. A refusal the sender should not retry (`setReject`, a permanent failure) is used only for deliberate refusals, such as an Unmatched message on a Domain set to reject them.

## Consequences

- When the database is down, a forwarded Message is lost from Mail Router for good: only the Forwarding destination has it.
- Retries are normal (Cloudflare runs the handler once per recipient, and a sender retries the whole email if any recipient fails), so saving is deduplicated on (recipient Address, `Message-ID`) and only a newly saved Message is forwarded. Mail without a `Message-ID` is never treated as a duplicate.
- A forward that fails after a successful save is recorded on the Message instead of failing the delivery.
