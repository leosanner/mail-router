import { useCallback, useEffect, useState } from "react";
import type { ForwardingDestination, ForwardingDestinationList } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import { api } from "../lib/api";

/** The shared list of Forwarding destinations, with live Pending or Verified status. */
export function DestinationsPage() {
  const { t } = useI18n();
  const [destinations, setDestinations] = useState<ForwardingDestination[] | null>(null);
  const [email, setEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    const body = await api<ForwardingDestinationList>("/forwarding-destinations");
    setDestinations(body.destinations);
  }, []);

  useEffect(() => {
    void load().catch(() => setError(true));
  }, [load]);

  async function addDestination() {
    setAdding(true);
    setError(false);
    try {
      await api<ForwardingDestination>("/forwarding-destinations", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setEmail("");
      await load();
    } catch {
      setError(true);
    } finally {
      setAdding(false);
    }
  }

  async function remove(destination: ForwardingDestination) {
    await api(`/forwarding-destinations/${destination.id}`, { method: "DELETE" });
    setConfirming(null);
    await load();
  }

  return (
    <>
      <h1>{t("destinations.title")}</h1>
      <p className="hint">{t("destinations.hint")}</p>
      <form
        className="add-domain"
        onSubmit={(event) => {
          event.preventDefault();
          void addDestination();
        }}
      >
        <label>
          {t("destinations.email")}
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <button type="submit" className="primary" disabled={adding}>
          {adding ? t("destinations.adding") : t("destinations.add")}
        </button>
      </form>
      {error ? <p className="error">{t("destinations.error.add")}</p> : null}
      {destinations && destinations.length === 0 ? <p>{t("destinations.empty")}</p> : null}
      {destinations && destinations.length > 0 ? (
        <ul className="address-list">
          {destinations.map((destination) => (
            <li key={destination.id} className="address-row">
              <header>
                <strong>{destination.email}</strong>
                <span className="hint">
                  {destination.status === "verified" ? t("destinations.verified") : t("destinations.pending")}
                </span>
              </header>
              <div className="address-actions">
                {confirming === destination.id ? (
                  <>
                    <button type="button" onClick={() => void remove(destination)}>
                      {t("destinations.confirmRemove")}
                    </button>
                    <button type="button" onClick={() => setConfirming(null)}>
                      {t("domains.addresses.cancel")}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirming(destination.id)}>
                    {t("destinations.remove")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
