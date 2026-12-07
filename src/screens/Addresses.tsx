import { useCallback, useEffect, useState } from "react";
import type { Address, AddressListResponse, ForwardingDestination, ForwardingDestinationList } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/catalogues";
import { api, ApiError } from "../lib/api";

/** Addresses on one Domain, plus the Unmatched messages setting. */
export function Addresses({
  domainId,
  domainName,
  rejectUnmatched,
  onRejectUnmatched,
}: {
  domainId: string;
  domainName: string;
  rejectUnmatched: boolean;
  onRejectUnmatched: (value: boolean) => Promise<void>;
}) {
  const { t } = useI18n();
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [localPart, setLocalPart] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<MessageKey | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftSignature, setDraftSignature] = useState("");
  const [draftDestinations, setDraftDestinations] = useState<string[]>([]);
  const [destinationChoices, setDestinationChoices] = useState<ForwardingDestination[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    const body = await api<AddressListResponse>(`/domains/${domainId}/addresses`);
    setAddresses(body.addresses);
  }, [domainId]);

  useEffect(() => {
    void load().catch(() => setAddresses([]));
  }, [load]);

  async function addAddress() {
    setAdding(true);
    setAddError(null);
    try {
      await api<Address>(`/domains/${domainId}/addresses`, {
        method: "POST",
        body: JSON.stringify({ localPart, displayName }),
      });
      setLocalPart("");
      setDisplayName("");
      await load();
    } catch (error: unknown) {
      const code = error instanceof ApiError ? error.code : "";
      setAddError(code === "invalid_local_part" || code === "address_exists" ? `domains.error.${code}` : "domains.error.add");
    } finally {
      setAdding(false);
    }
  }

  async function save(address: Address) {
    setSaving(true);
    try {
      await api<Address>(`/addresses/${address.id}`, {
        method: "PATCH",
        body: JSON.stringify({ displayName: draftName, signature: draftSignature, destinationIds: draftDestinations }),
      });
      setEditing(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function remove(address: Address) {
    await api(`/addresses/${address.id}`, { method: "DELETE" });
    setConfirming(null);
    await load();
  }

  return (
    <section>
      <h2>{t("domains.addresses.title")}</h2>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={rejectUnmatched}
          onChange={(event) => void onRejectUnmatched(event.target.checked)}
        />
        {t("domains.addresses.rejectUnmatched")}
      </label>
      <form
        className="address-form"
        onSubmit={(event) => {
          event.preventDefault();
          void addAddress();
        }}
      >
        <label>
          {t("domains.addresses.localPart")}
          <input value={localPart} onChange={(event) => setLocalPart(event.target.value)} required />
        </label>
        <label>
          {t("domains.addresses.displayName")}
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={adding}>
          {adding ? t("domains.addresses.adding") : t("domains.addresses.add")}
        </button>
        {addError ? <p className="error">{t(addError)}</p> : null}
      </form>
      {addresses && addresses.length === 0 ? <p>{t("domains.addresses.empty")}</p> : null}
      {addresses && addresses.length > 0 ? (
        <ul className="address-list">
          {addresses.map((address) => (
            <li key={address.id} className="address-row">
              <header>
                <strong>
                  {address.displayName ? `${address.displayName} ` : null}
                  <span>
                    {address.localPart}@{domainName}
                  </span>
                </strong>
                {address.canSend ? null : <span className="hint">{t("domains.addresses.cantSend")}</span>}
              </header>
              {editing === address.id ? (
                <form
                  className="address-editor"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void save(address);
                  }}
                >
                  <label>
                    {t("domains.addresses.displayName")}
                    <input value={draftName} onChange={(event) => setDraftName(event.target.value)} />
                  </label>
                  <label>
                    {t("domains.addresses.signature")}
                    <textarea value={draftSignature} onChange={(event) => setDraftSignature(event.target.value)} />
                  </label>
                  <p className="hint">{t("domains.addresses.signatureHint")}</p>
                  <fieldset className="address-editor">
                    <legend>{t("domains.addresses.destinations")}</legend>
                    {destinationChoices.length === 0 ? <p className="hint">{t("destinations.empty")}</p> : null}
                    {destinationChoices.map((destination) => (
                      <label key={destination.id} className="checkbox">
                        <input
                          type="checkbox"
                          disabled={destination.status !== "verified"}
                          checked={draftDestinations.includes(destination.id)}
                          onChange={(event) =>
                            setDraftDestinations((current) =>
                              event.target.checked
                                ? [...current, destination.id]
                                : current.filter((id) => id !== destination.id),
                            )
                          }
                        />
                        {destination.email}
                        {destination.status === "verified" ? "" : ` — ${t("destinations.pending")}`}
                      </label>
                    ))}
                  </fieldset>
                  <div className="address-actions">
                    <button type="submit" className="primary" disabled={saving}>
                      {saving ? t("domains.addresses.saving") : t("domains.addresses.save")}
                    </button>
                    <button type="button" onClick={() => setEditing(null)}>
                      {t("domains.addresses.cancel")}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="address-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(address.id);
                      setDraftName(address.displayName);
                      setDraftSignature(address.signature);
                      setDraftDestinations(address.destinationIds);
                      setConfirming(null);
                      void api<ForwardingDestinationList>("/forwarding-destinations")
                        .then((body) => setDestinationChoices(body.destinations))
                        .catch(() => setDestinationChoices([]));
                    }}
                  >
                    {t("domains.addresses.edit")}
                  </button>
                  {confirming === address.id ? (
                    <>
                      <span className="hint">{t("domains.addresses.deleteKeepsMessages")}</span>
                      <button type="button" onClick={() => void remove(address)}>
                        {t("domains.addresses.confirmDelete")}
                      </button>
                      <button type="button" onClick={() => setConfirming(null)}>
                        {t("domains.addresses.cancel")}
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirming(address.id)}>
                      {t("domains.addresses.delete")}
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
