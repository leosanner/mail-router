import type { Language } from "./language";

/** Shapes shared by the Worker's /api and the app. */

export type Preferences = {
  /** The Owner's chosen UI language, or null before they choose one. */
  language: Language | null;
};

/** The signed-in Owner as GET /api/me returns them: identity plus preferences. */
export type OwnerProfile = {
  id: string;
  email: string;
  preferences: Preferences;
};

export type UpdatePreferencesRequest = { language: Language };

/** A Cloudflare zone the Instance's token can see. */
export type ZoneSummary = {
  id: string;
  name: string;
  /** True when this zone is already a Domain. */
  added: boolean;
};

export type ZoneListResponse = { zones: ZoneSummary[] };

export type ReceivingStatus = "not_set_up" | "active" | "needs_attention";
export type SendingStatus = "not_set_up" | "pending" | "active" | "failed";

export type SendingView = {
  status: SendingStatus;
  error: string | null;
  records: { name: string; type: string; status: string }[];
};

export type DomainSummary = {
  id: string;
  name: string;
  zoneId: string;
  sendingRequested: boolean;
  rejectUnmatched: boolean;
  sending: SendingView;
  receiving: { status: ReceivingStatus };
};

/** A Domain plus what Mail Router itself created, as removal later relies on it. */
export type DomainDetail = DomainSummary & {
  created: {
    emailRouting: boolean;
    catchAll: boolean;
    catchAllReplaced: boolean;
    dmarcRecordId: string | null;
  };
};

export type CreateDomainRequest = { zoneId: string; sending: boolean };

/** An Address on a Domain. `canSend` is false until that Domain's Sending is active. */
export type Address = {
  id: string;
  domainId: string;
  localPart: string;
  displayName: string;
  signature: string;
  canSend: boolean;
  destinationIds: string[];
};

export type ForwardingDestinationStatus = "pending" | "verified";

export type ForwardingDestination = {
  id: string;
  email: string;
  status: ForwardingDestinationStatus;
};

export type ForwardingDestinationList = { destinations: ForwardingDestination[] };

export type AddressListResponse = { addresses: Address[] };

export type CreateAddressRequest = { localPart: string; displayName?: string };

export type UpdateAddressRequest = { displayName?: string; signature?: string };

export type UpdateDomainRequest = { rejectUnmatched?: boolean };

export type DomainListResponse = { domains: DomainSummary[] };

export type SetupAction = "create" | "keep" | "change" | "delete";

/** A DNS record the plan will create, keep, edit or delete. */
export type PlanRecord = { type: string; name: string; content: string };

/** One step of a Domain setup plan. `kind` is what the UI translates. */
export type SetupChange = {
  id: string;
  /** `resend_domain` creates the domain in Resend; `resend` steps are the records it returns. */
  kind: "email_routing" | "catch_all" | "dns" | "dmarc" | "resend_domain" | "resend";
  action: SetupAction;
  requiresConfirmation: boolean;
  /** The record this step is about. For a change, this is the value it has today. */
  record?: PlanRecord;
  /** The value to write when a Resend record replaces a different one. */
  desired?: string;
  priority?: number;
  /** Cloudflare id of a record a Resend step will edit. */
  dnsRecordId?: string;
  /** What an existing catch-all does today, when setup would replace it. */
  catchAll?: { type: string; value: string[] };
};

export type RemovalChange = {
  kind: "email_routing" | "catch_all" | "resend" | "dmarc";
  action: "disable" | "delete" | "leave";
};

export type RemovalPreview = {
  changes: RemovalChange[];
  /** True when Mail Router replaced a catch-all that cannot be put back. */
  catchAllReplaced: boolean;
  addresses: { localPart: string }[];
  /** Messages (Unmatched messages included) removal deletes, with their files. */
  messageCount: number;
};

export type SetupPlan = {
  changes: SetupChange[];
  /** Present when the Domain was added with Sending requested. */
  sending?: { region: string; regionDiffers: boolean; error: string | null };
};

/** A mailbox as an email header names it. */
export type Mailbox = { address: string; name: string };

/** A Message as the inbox lists it: no bodies. */
export type MessageSummary = {
  id: string;
  domainId: string;
  /** Null for an Unmatched message, or once the Address was removed. */
  addressId: string | null;
  /** The address the Message was sent to, as received. */
  recipient: string;
  unmatched: boolean;
  from: Mailbox;
  subject: string;
  snippet: string;
  /** From the Date header; null when missing or unreadable. */
  sentAt: string | null;
  receivedAt: string;
  hasAttachments: boolean;
  read: boolean;
  archived: boolean;
};

export type MessageListResponse = { messages: MessageSummary[]; nextCursor: string | null };

/** A result word Cloudflare recorded (`pass`, `fail`, `none`, ...), or null when unavailable. */
export type AuthenticationResults = { spf: string | null; dkim: string | null; dmarc: string | null };

export type MessageAttachment = {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  inline: boolean;
};

export type ForwardOutcome = "forwarded" | "failed" | "skipped_unverified";

export type MessageForward = { destination: string; outcome: ForwardOutcome; reason: string | null };

export type MessageDetail = MessageSummary & {
  to: Mailbox[];
  cc: Mailbox[];
  replyTo: Mailbox[];
  messageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  text: string;
  hasHtml: boolean;
  authentication: AuthenticationResults;
  attachments: MessageAttachment[];
  forwards: MessageForward[];
};

/** The sanitised HTML body, ready for a sandboxed frame. */
export type MessageHtml = { html: string };

export type UpdateMessagesRequest = { ids: string[]; read?: boolean; archived?: boolean };

/** Domains and their Addresses for the inbox navigation, with unread counts (Archived excluded). */
export type InboxNavigation = {
  domains: {
    id: string;
    name: string;
    unmatchedUnread: number;
    addresses: { id: string; localPart: string; displayName: string; unread: number }[];
  }[];
};

/** Stable error codes the /api returns in `{ error }`. */
export type ApiErrorCode =
  | "unauthorized"
  | "not_allowlisted"
  | "instance_misconfigured"
  | "invalid_request"
  | "not_found"
  | "not_a_zone"
  | "domain_exists"
  | "invalid_local_part"
  | "address_exists"
  | "destination_not_verified"
  | "provider_error"
  | "confirmation_required";

/** `instance_misconfigured` names the settings the Owner still has to set. */
export type MisconfiguredResponse = {
  error: "instance_misconfigured";
  settings?: string[];
};
