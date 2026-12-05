/** English UI strings: the source catalogue every other language mirrors. */
export const en = {
  "app.name": "Mail Router",
  "common.loading": "Loading…",
  "common.signOut": "Sign out",

  "signIn.prompt": "Sign in to continue.",
  "signIn.google": "Sign in with Google",
  "signIn.redirecting": "Redirecting…",
  "signIn.failed": "Sign-in failed. Please try again.",
  "signIn.notConfigured": "This Instance has no Neon Auth URL configured.",

  "accessNotGranted.title": "Access not granted",
  "accessNotGranted.body": "You are signed in, but this Google account is not allowed to use this Mail Router.",

  "error.misconfigured.title": "Instance misconfigured",
  "error.misconfigured.body": "This Instance is not fully configured. Check its Allowlist and Neon Auth URL.",
  "error.generic.title": "Something went wrong",
  "error.generic.body": "Reload the page to try again.",

  "shell.nav": "Main",
  "shell.accountMenu": "Account",
  "shell.home.title": "Welcome",
  "shell.home.body": "Your Instance is running. Inbox and writing arrive in later releases.",

  "domains.nav": "Domains",
  "domains.title": "Domains",
  "domains.empty": "No Domains yet. Add one from a Cloudflare zone.",
  "domains.sending": "Sending",
  "domains.receiving": "Receiving",
  "domains.status.not_set_up": "Not set up",
  "domains.status.pending": "Pending",
  "domains.status.active": "Active",
  "domains.status.failed": "Failed",
  "domains.status.needs_attention": "Needs attention",
  "domains.sending.retry": "Retry Sending",
  "domains.sending.retrying": "Retrying Sending…",
  "domains.sending.region": "Resend will use the {region} region.",
  "domains.sending.regionDiffers": "This Domain already exists in Resend in {region}, so that region is used.",
  "domains.sending.records": "Records Resend has not verified yet:",
  "domains.plan.resend.create": "Add the {type} record {name} that Resend needs for Sending.",
  "domains.plan.resend.change": "Replace the {type} record {name}. Today it is {content}.",
  "domains.plan.resend.keep": "Leave the {type} record {name} as Resend expects it.",
  "domains.checkAgain": "Check again",
  "domains.back": "All Domains",
  "domains.plan.title": "Domain setup",
  "domains.plan.apply": "Apply",
  "domains.plan.applying": "Applying…",
  "domains.plan.emailRouting.create": "Turn on Email Routing. Cloudflare will add and lock MX, SPF and DKIM records.",
  "domains.plan.emailRouting.keep": "Email Routing is already on, with its MX, SPF and DKIM records.",
  "domains.plan.catchAll.create": "Point the catch-all rule at this Worker, so inbound mail arrives here.",
  "domains.plan.catchAll.keep": "The catch-all already sends inbound mail to this Worker.",
  "domains.plan.catchAll.changeForward":
    "Replace the catch-all that forwards to {target}. That behaviour ends, and the previous rule cannot be restored.",
  "domains.plan.catchAll.changeOther":
    "Replace the catch-all rule. What it does today ends, and the previous rule cannot be restored.",
  "domains.plan.dns.deleteMx":
    "Delete the MX record pointing at {content}. That provider will stop receiving mail for this Domain.",
  "domains.plan.dns.changeSpf":
    "Add include:_spf.mx.cloudflare.net to the existing SPF record, and keep the rest. Today it is: {content}.",
  "domains.plan.dns.keepMx": "Leave the MX record {content} as it is.",
  "domains.plan.dns.keepSpf": "Leave the SPF record as it is: {content}.",
  "domains.plan.dmarc.create": "Add a monitoring-only DMARC record: v=DMARC1; p=none.",
  "domains.plan.dmarc.keep": "Leave the existing DMARC record alone ({content}).",
  "domains.error.setup": "Domain setup failed.",
  "domains.error.notFound": "That Domain was not found.",
  "domains.add.zone": "Cloudflare zone",
  "domains.add.zonePlaceholder": "Choose a zone",
  "domains.add.already": "Already added",
  "domains.add.sending": "Set up Sending",
  "domains.add.submit": "Add Domain",
  "domains.add.submitting": "Adding…",
  "domains.config.title": "Cloudflare is not configured",
  "domains.config.lead": "Set what this Instance is missing, then reload.",
  "domains.config.cloudflareApiToken":
    "CLOUDFLARE_API_TOKEN is a secret. Set it with npx wrangler secret put CLOUDFLARE_API_TOKEN, or in .dev.vars on your computer. The token needs Zone Read, DNS Write, Zone Settings Write, Email Routing Rules Write and Email Routing Addresses Write.",
  "domains.config.cloudflareAccountId":
    "CLOUDFLARE_ACCOUNT_ID is your Cloudflare account id. Set it as a Worker variable, or in .dev.vars locally. You can find it on the account overview in the Cloudflare dashboard.",
  "domains.config.resendApiKey":
    "RESEND_API_KEY is a secret. Set it with npx wrangler secret put RESEND_API_KEY, or in .dev.vars on your computer. Use a full-access key.",
  "domains.config.resendRegion":
    "RESEND_REGION must be us-east-1, eu-west-1, sa-east-1 or ap-northeast-1. Set it as a Worker variable, or in .dev.vars locally. Leave it unset to use us-east-1.",
  "domains.error.load": "Could not load Domains.",
  "domains.error.add": "Could not add that Domain.",
  "domains.error.not_a_zone": "That zone is not available to this Instance.",
  "domains.error.domain_exists": "That zone is already a Domain.",

  "language.label": "Language",
  "language.en": "English",
  "language.pt-BR": "Português (Brasil)",
  "language.saveFailed": "Could not save your language. It applies on this device only.",
} as const;

export type MessageKey = keyof typeof en;
