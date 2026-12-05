import { useI18n } from "../i18n/I18nProvider";
import { LanguageToggle } from "../i18n/LanguageToggle";
import { signOut } from "../lib/auth";

export function AccessNotGranted() {
  const { t } = useI18n();

  return (
    <main className="centered">
      <section className="card">
        <h1>{t("accessNotGranted.title")}</h1>
        <p>{t("accessNotGranted.body")}</p>
        <button type="button" onClick={() => signOut()}>
          {t("common.signOut")}
        </button>
        <footer className="card-footer">
          <LanguageToggle />
        </footer>
      </section>
    </main>
  );
}
