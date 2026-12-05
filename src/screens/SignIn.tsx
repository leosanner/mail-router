import { useState } from "react";
import { isAuthConfigured, signInWithGoogle } from "../lib/auth";

export function SignIn() {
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
        <h1>Mail Router</h1>
        <p>Sign in to continue.</p>
        <button type="button" className="primary" onClick={onSignIn} disabled={pending || !isAuthConfigured}>
          {pending ? "Redirecting…" : "Sign in with Google"}
        </button>
        {!isAuthConfigured && <p className="error">This Instance has no Neon Auth URL configured.</p>}
        {failed && <p className="error">Sign-in failed. Please try again.</p>}
      </section>
    </main>
  );
}
