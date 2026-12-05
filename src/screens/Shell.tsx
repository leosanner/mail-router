import type { MeResponse } from "../../shared/api-types";
import { signOut } from "../lib/auth";

export function Shell({ me }: { me: MeResponse }) {
  return (
    <div className="shell">
      <header className="shell-header">
        <span className="brand">Mail Router</span>
        <nav aria-label="Main" className="shell-nav" />
        <details className="account-menu">
          <summary>{me.email}</summary>
          <div className="account-menu-panel">
            <button type="button" onClick={() => signOut()}>
              Sign out
            </button>
          </div>
        </details>
      </header>
      <main className="shell-main">
        <h1>Welcome</h1>
        <p>Your Instance is running. Domains, inbox and writing arrive in later releases.</p>
      </main>
    </div>
  );
}
