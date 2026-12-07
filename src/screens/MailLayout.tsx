import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useSearchParams } from "react-router";
import type { InboxNavigation } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import { api } from "../lib/api";

type InboxNavigationContextValue = { navigation: InboxNavigation | null; refresh: () => void };

const InboxNavigationContext = createContext<InboxNavigationContextValue>({ navigation: null, refresh: () => {} });

/** The navigation's Domains, Addresses and unread counts; call `refresh` after changing read or Archived state. */
export function useInboxNavigation(): InboxNavigationContextValue {
  return useContext(InboxNavigationContext);
}

function Count({ value }: { value: number }) {
  return value > 0 ? <span className="unread-count">{value}</span> : null;
}

/** Highlights a filter link only when the URL's filters are exactly its own. */
function FilterLink({ to, label, count }: { to: string; label: string; count?: number }) {
  const [params] = useSearchParams();
  const target = new URLSearchParams(to.split("?")[1] ?? "");
  const current = new URLSearchParams();
  for (const name of ["view", "domain", "address"]) {
    const value = params.get(name);
    if (value) current.set(name, value);
  }
  const active = current.toString() === target.toString();
  return (
    <NavLink to={to} end className={() => (active ? "active" : "")} aria-current={active ? "page" : undefined}>
      <span>{label}</span>
      {count === undefined ? null : <Count value={count} />}
    </NavLink>
  );
}

/** Inbox and Message views, beside navigation per Domain and Address with unread counts. */
export function MailLayout() {
  const { t } = useI18n();
  const [navigation, setNavigation] = useState<InboxNavigation | null>(null);

  const refresh = useCallback(() => {
    void api<InboxNavigation>("/inbox-navigation")
      .then(setNavigation)
      .catch(() => setNavigation((current) => current));
  }, []);

  useEffect(refresh, [refresh]);

  return (
    <InboxNavigationContext.Provider value={{ navigation, refresh }}>
      <div className="mail-layout">
        <nav className="mailbox-nav" aria-label={t("inbox.navLabel")}>
          <FilterLink to="/" label={t("inbox.all")} />
          {navigation?.domains.map((domain) => (
            <section key={domain.id}>
              <FilterLink to={`/?domain=${domain.id}`} label={domain.name} />
              <ul>
                {domain.addresses.map((address) => (
                  <li key={address.id}>
                    <FilterLink to={`/?address=${address.id}`} label={address.localPart} count={address.unread} />
                  </li>
                ))}
                <li>
                  <FilterLink
                    to={`/?view=unmatched&domain=${domain.id}`}
                    label={t("inbox.unmatched.nav")}
                    count={domain.unmatchedUnread}
                  />
                </li>
              </ul>
            </section>
          ))}
        </nav>
        <div className="mail-main">
          <Outlet />
        </div>
      </div>
    </InboxNavigationContext.Provider>
  );
}
