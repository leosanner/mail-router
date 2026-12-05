import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Preferences, UpdatePreferencesRequest } from "../../shared/api-types";
import { isLanguage, resolveLanguage, type Language } from "../../shared/language";
import { api } from "../lib/api";
import { useOwner } from "../lib/owner";
import { catalogues, type MessageKey } from "./catalogues";

const REMEMBERED_KEY = "mail-router.language";

function readRemembered(): string | null {
  try {
    return localStorage.getItem(REMEMBERED_KEY);
  } catch {
    return null;
  }
}

function remember(language: Language) {
  try {
    localStorage.setItem(REMEMBERED_KEY, language);
  } catch {
    // Storage unavailable (private mode): the choice lasts for this page only.
  }
}

type I18nContextValue = {
  language: Language;
  t: (key: MessageKey) => string;
  /** Applies a language now, remembers it on this device and, once allowed in, saves it to the Owner's preferences. */
  chooseLanguage: (language: Language) => Promise<void>;
  saveFailed: boolean;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const { state } = useOwner();
  const stored = state.status === "ready" ? state.owner.preferences.language : null;
  const [chosen, setChosen] = useState<Language | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  const language =
    chosen ?? resolveLanguage({ stored, remembered: readRemembered(), browser: navigator.languages ?? [] });

  // The stored preference follows the Owner across devices: keep this device in step with it.
  useEffect(() => {
    if (stored) remember(stored);
  }, [stored]);

  // A language chosen while signed out becomes the Owner's preference once they are let in
  // and have none yet, so it follows them to their other devices too.
  const needsInitialSave = state.status === "ready" && stored === null;
  useEffect(() => {
    const remembered = readRemembered();
    if (!needsInitialSave || !isLanguage(remembered)) return;
    const body: UpdatePreferencesRequest = { language: remembered };
    api<Preferences>("/me/preferences", { method: "PATCH", body: JSON.stringify(body) }).catch(() => {});
  }, [needsInitialSave]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const chooseLanguage = useCallback(
    async (next: Language) => {
      setChosen(next);
      remember(next);
      setSaveFailed(false);
      if (state.status !== "ready") return;
      try {
        const body: UpdatePreferencesRequest = { language: next };
        await api<Preferences>("/me/preferences", { method: "PATCH", body: JSON.stringify(body) });
      } catch {
        setSaveFailed(true);
      }
    },
    [state.status],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ language, t: (key) => catalogues[language][key], chooseLanguage, saveFailed }),
    [language, chooseLanguage, saveFailed],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside <I18nProvider>");
  return value;
}
