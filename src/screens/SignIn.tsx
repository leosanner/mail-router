import { useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { LanguageToggle } from "../i18n/LanguageToggle";
import { isAuthConfigured, signInWithGoogle } from "../lib/auth";

export function SignIn() {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function onSignIn() {
    setPending(true);
    setFailed(false);
    try {
      await signInWithGoogle();
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <main className="centered">
      <section className="card">
        <h1>{t("app.name")}</h1>
        <p>{t("signIn.prompt")}</p>
        <button type="button" className="primary" onClick={onSignIn} disabled={pending || !isAuthConfigured}>
          {pending ? t("signIn.redirecting") : t("signIn.google")}
        </button>
        {!isAuthConfigured && <p className="error">{t("signIn.notConfigured")}</p>}
        {failed && <p className="error">{t("signIn.failed")}</p>}
        <footer className="card-footer">
          <LanguageToggle />
        </footer>
      </section>
    </main>
  );
}
