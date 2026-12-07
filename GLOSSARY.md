# Mail Router

Lets its owner send and receive email on their own domains from one place, for humans now and AI agents later.

## Domains and addresses

**Domain**:
A domain name the owner has added to Mail Router so it can send and receive mail on it. It is always the root of a Cloudflare-hosted zone, never a subdomain.
_Avoid_: Zone, site, tenant

**Sending**:
A Domain's ability to send mail, granted once Resend has verified it. A Domain without it is **receive-only**.
_Avoid_: Outbound enabled, verified

**Receiving**:
A Domain's ability to accept inbound mail, active once Cloudflare Email Routing delivers its mail to Mail Router.
_Avoid_: Inbound enabled, routing

**Domain setup**:
The repeatable process that brings a Domain to Sending and Receiving by configuring Resend and Cloudflare on the owner's behalf.
_Avoid_: Onboarding, provisioning, install

**Address**:
A named mailbox on a Domain (e.g. `contact@example.com`), with an optional display name. The only identities mail can be sent from. Its local part never changes once created.
_Avoid_: Mailbox, alias, sender, account

**Signature**:
The text an Address appends to the mail it sends. Each Address has at most one.
_Avoid_: Footer, sign-off

**Forwarding destination**:
An external inbox (e.g. a personal Gmail) that Addresses can copy their inbound mail to. One shared list serves every Address, and each destination must be verified by Cloudflare before forwarding to it works.
_Avoid_: Forward target, redirect

## Mail

**Message**:
A single email, either inbound (received on a Domain) or outbound (sent from an Address). An inbound email sent to several Addresses becomes one Message per Address, each read and Archived on its own. The same email arriving twice for the same Address is one Message.
_Avoid_: Mail, item

**Unmatched message**:
An inbound Message sent to a Domain at a local part that is not a defined Address. Kept unless the Domain is set to reject them.
_Avoid_: Orphan, catch-all mail, unknown mail

**Conversation**:
A group of Messages linked by replies, read together as one exchange.
_Avoid_: Thread, chain

**Draft**:
An outbound Message that has been written but not sent yet, by the owner or by an Agent, waiting to be reviewed and sent.
_Avoid_: Pending message, outbox

**Archived**:
A Message that has been moved out of the inbox view without being deleted.
_Avoid_: Done, hidden

**Delivery status**:
What happened to an outbound Message after sending: delivered, bounced or complained (marked as spam by the recipient).
_Avoid_: Sending state, result

**Authentication results**:
The SPF, DKIM and DMARC verdicts Cloudflare recorded for an inbound Message. A Message whose DMARC did not pass is shown with a warning, never hidden or refused.
_Avoid_: Spam score, verification

**Attachment**:
A file that arrived with an inbound Message.
_Avoid_: File, upload

## Access

**Instance**:
One deployed copy of Mail Router, running on its Owner's own Cloudflare, Neon and Resend accounts.
_Avoid_: Tenant, deployment, workspace

**Owner**:
A person allowed into Mail Router, identified by a Google account on the Allowlist. Today there is exactly one.
_Avoid_: User, admin, account

**Allowlist**:
The set of email addresses allowed to use Mail Router. Signing in with a Google account not on it grants nothing.
_Avoid_: Whitelist, invite list

**Agent**:
An AI client that reads and sends mail on the Owner's behalf through its own Agent key. Agents never change configuration.
_Avoid_: Bot, integration, assistant

**Agent key**:
The credential an Agent uses, scoped to a chosen set of Addresses that it may read from and send as.
_Avoid_: API key, token

**Send policy**:
The setting on an Agent key that decides whether the Agent's outbound mail is sent immediately or saved as a Draft. Defaults to Draft.
_Avoid_: Approval mode, permission
