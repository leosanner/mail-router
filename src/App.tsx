import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { OwnerProvider, useOwner } from "./lib/owner";
import { AccessNotGranted } from "./screens/AccessNotGranted";
import { Shell } from "./screens/Shell";
import { SignIn } from "./screens/SignIn";
import { StatusScreen } from "./screens/StatusScreen";

/** Sends each Owner state to its route; the server's /api/me answer decides access. */
function AppRoutes() {
  const { state } = useOwner();

  if (state.status === "loading") return <StatusScreen message="Loading…" />;
  if (state.status === "misconfigured")
    return <StatusScreen title="Instance misconfigured" message="This Instance is not fully configured. Check its Allowlist and Neon Auth URL." />;
  if (state.status === "error") return <StatusScreen title="Something went wrong" message="Reload the page to try again." />;

  const home = { "signed-out": "/sign-in", "not-allowlisted": "/access-not-granted", ready: "/" }[state.status];

  return (
    <Routes>
      <Route path="/sign-in" element={state.status === "signed-out" ? <SignIn /> : <Navigate to={home} replace />} />
      <Route
        path="/access-not-granted"
        element={state.status === "not-allowlisted" ? <AccessNotGranted /> : <Navigate to={home} replace />}
      />
      <Route path="/" element={state.status === "ready" ? <Shell me={state.me} /> : <Navigate to={home} replace />} />
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <OwnerProvider>
        <AppRoutes />
      </OwnerProvider>
    </BrowserRouter>
  );
}
