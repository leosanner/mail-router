import { signOut } from "../lib/auth";

export function AccessNotGranted() {
  return (
    <main className="centered">
      <section className="card">
        <h1>Access not granted</h1>
        <p>You are signed in, but this Google account is not allowed to use this Mail Router.</p>
        <button type="button" onClick={() => signOut()}>
          Sign out
        </button>
      </section>
    </main>
  );
}
