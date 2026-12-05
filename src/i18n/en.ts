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
