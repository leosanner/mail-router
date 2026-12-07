import { NavLink, Outlet } from "react-router";
import type { OwnerProfile } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import { LanguageToggle } from "../i18n/LanguageToggle";
import { signOut } from "../lib/auth";

/** The signed-in layout later specs plug into: header, navigation, account menu. */
export function Shell({ owner }: { owner: OwnerProfile }) {
  const { t } = useI18n();

  return (
    <div className="shell">
      <header className="shell-header">
        <span className="brand">{t("app.name")}</span>
        <nav aria-label={t("shell.nav")} className="shell-nav">
          <NavLink to="/" end>
            {t("inbox.nav")}
          </NavLink>
          <NavLink to="/domains">{t("domains.nav")}</NavLink>
          <NavLink to="/destinations">{t("destinations.nav")}</NavLink>
        </nav>
        <details className="account-menu">
          <summary aria-label={t("shell.accountMenu")}>{owner.email}</summary>
          <div className="account-menu-panel">
            <LanguageToggle />
            <button type="button" onClick={() => signOut()}>
              {t("common.signOut")}
            </button>
          </div>
        </details>
      </header>
      <main className="shell-main">
        <Outlet />
      </main>
    </div>
  );
}
