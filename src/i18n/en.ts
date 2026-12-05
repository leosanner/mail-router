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
  "shell.home.body": "Your Instance is running. Domains, inbox and writing arrive in later releases.",

  "language.label": "Language",
  "language.en": "English",
  "language.pt-BR": "Português (Brasil)",
  "language.saveFailed": "Could not save your language. It applies on this device only.",
} as const;

export type MessageKey = keyof typeof en;
