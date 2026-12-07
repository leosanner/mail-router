import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import type { RemovalChange, RemovalPreview } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/catalogues";
import { api, ApiError } from "../lib/api";
import { fill } from "../lib/format";

function changeKey(change: RemovalChange): MessageKey {
  if (change.kind === "email_routing") {
    return change.action === "disable" ? "domains.remove.emailRouting.disable" : "domains.remove.emailRouting.leave";
  }
  if (change.kind === "catch_all") {
    return change.action === "disable" ? "domains.remove.catchAll.disable" : "domains.remove.catchAll.leave";
  }
  if (change.kind === "resend") {
    return change.action === "delete" ? "domains.remove.resend.delete" : "domains.remove.resend.leave";
  }
  return change.action === "delete" ? "domains.remove.dmarc.delete" : "domains.remove.dmarc.leave";
}

/** Preview of what removing a Domain undoes, confirmed by typing its name. */
export function Removal({ domainId, domainName }: { domainId: string; domainName: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<RemovalPreview | null>(null);
  const [confirm, setConfirm] = useState("");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<RemovalPreview>(`/domains/${domainId}/removal-preview`)
      .then(setPreview)
      .catch(() => setPreview(null));
  }, [domainId]);

  async function remove() {
    setRemoving(true);
    setError(null);
    try {
      await api(`/domains/${domainId}`, { method: "DELETE", body: JSON.stringify({ confirm }) });
      navigate("/domains");
    } catch (caught: unknown) {
      setError(caught instanceof ApiError && caught.detail ? caught.detail : t("domains.error.setup"));
    } finally {
      setRemoving(false);
    }
  }

  if (!preview) return null;

  return (
    <section>
      <h2>{t("domains.remove.title")}</h2>
      <p>{t("domains.remove.lead")}</p>
      <ul className="plan">
        {preview.changes.map((change) => (
          <li key={change.kind}>{t(changeKey(change))}</li>
        ))}
        {preview.catchAllReplaced ? <li>{t("domains.remove.catchAll.replaced")}</li> : null}
      </ul>
      {preview.addresses.length > 0 ? (
        <>
          <p>{t("domains.remove.addresses")}</p>
          <ul>
            {preview.addresses.map((address) => (
              <li key={address.localPart}>
                {address.localPart}@{domainName}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>{t("domains.remove.noAddresses")}</p>
      )}
      <p className={preview.messageCount > 0 ? "notice warning" : undefined}>
        {preview.messageCount > 0
          ? fill(t("domains.remove.messages"), { count: String(preview.messageCount) })
          : t("domains.remove.noMessages")}
      </p>
      <form
        className="address-form"
        onSubmit={(event) => {
          event.preventDefault();
          void remove();
        }}
      >
        <label>
          {t("domains.remove.confirm")}
          <input value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="off" />
        </label>
        <button type="submit" className="danger" disabled={removing || confirm !== domainName}>
          {removing ? t("domains.remove.removing") : t("domains.remove.submit")}
        </button>
        {error ? <p className="error">{error}</p> : null}
      </form>
    </section>
  );
}
