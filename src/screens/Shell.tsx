import type { MeResponse } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import { LanguageToggle } from "../i18n/LanguageToggle";
import { signOut } from "../lib/auth";

/** The signed-in layout later specs plug into: header, navigation, account menu. */
export function Shell({ me }: { me: MeResponse }) {
  const { t } = useI18n();

  return (
    <div className="shell">
      <header className="shell-header">
        <span className="brand">{t("app.name")}</span>
        <nav aria-label={t("shell.nav")} className="shell-nav" />
        <details className="account-menu">
          <summary aria-label={t("shell.accountMenu")}>{me.email}</summary>
          <div className="account-menu-panel">
            <LanguageToggle />
            <button type="button" onClick={() => signOut()}>
              {t("common.signOut")}
            </button>
          </div>
        </details>
      </header>
      <main className="shell-main">
        <h1>{t("shell.home.title")}</h1>
        <p>{t("shell.home.body")}</p>
      </main>
    </div>
  );
}
