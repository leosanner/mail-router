/** The languages the UI ships in. */
export const LANGUAGES = ["en", "pt-BR"] as const;

export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = "en";

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

/** Portuguese browsers get pt-BR (the only Portuguese catalogue); everything else English. */
function fromBrowser(browser: readonly string[]): Language {
  const first = browser[0]?.toLowerCase() ?? "";
  return first === "pt" || first.startsWith("pt-") ? "pt-BR" : DEFAULT_LANGUAGE;
}

/**
 * Picks the UI language: the Owner's stored preference (known only once signed
 * in and allowlisted), else the choice remembered on this device, else the
 * browser's first preferred language.
 */
export function resolveLanguage(input: {
  stored: string | null | undefined;
  remembered: string | null | undefined;
  browser: readonly string[];
}): Language {
  if (isLanguage(input.stored)) return input.stored;
  if (isLanguage(input.remembered)) return input.remembered;
  return fromBrowser(input.browser);
}
