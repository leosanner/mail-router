import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { I18nProvider, useI18n } from "./i18n/I18nProvider";
import { OwnerProvider, useOwner } from "./lib/owner";
import { AccessNotGranted } from "./screens/AccessNotGranted";
import { DestinationsPage } from "./screens/Destinations";
import { DomainPage } from "./screens/DomainPage";
import { DomainsPage } from "./screens/Domains";
import { InboxPage } from "./screens/Inbox";
import { MailLayout } from "./screens/MailLayout";
import { MessageView } from "./screens/MessageView";
import { Shell } from "./screens/Shell";
import { SignIn } from "./screens/SignIn";
import { StatusScreen } from "./screens/StatusScreen";

/** Sends each Owner state to its route; the server's /api/me answer decides access. */
function AppRoutes() {
  const { state } = useOwner();
  const { t } = useI18n();

  if (state.status === "loading") return <StatusScreen message={t("common.loading")} />;
  if (state.status === "misconfigured")
    return <StatusScreen title={t("error.misconfigured.title")} message={t("error.misconfigured.body")} />;
  if (state.status === "error") return <StatusScreen title={t("error.generic.title")} message={t("error.generic.body")} />;

  const home = { "signed-out": "/sign-in", "not-allowlisted": "/access-not-granted", ready: "/" }[state.status];

  return (
    <Routes>
      <Route path="/sign-in" element={state.status === "signed-out" ? <SignIn /> : <Navigate to={home} replace />} />
      <Route
        path="/access-not-granted"
        element={state.status === "not-allowlisted" ? <AccessNotGranted /> : <Navigate to={home} replace />}
      />
      <Route path="/" element={state.status === "ready" ? <Shell owner={state.owner} /> : <Navigate to={home} replace />}>
        <Route element={<MailLayout />}>
          <Route index element={<InboxPage />} />
          <Route path="messages/:messageId" element={<MessageView />} />
        </Route>
        <Route path="domains" element={<DomainsPage />} />
        <Route path="domains/:domainId" element={<DomainPage />} />
        <Route path="destinations" element={<DestinationsPage />} />
      </Route>
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <OwnerProvider>
        <I18nProvider>
          <AppRoutes />
        </I18nProvider>
      </OwnerProvider>
    </BrowserRouter>
  );
}
