import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { DomainListResponse, DomainSummary, ZoneListResponse, ZoneSummary } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/catalogues";
import { api, ApiError } from "../lib/api";
import { receivingStatusKey, sendingStatusKey } from "./receiving-status";

const settingExplanation: Record<string, MessageKey> = {
  CLOUDFLARE_API_TOKEN: "domains.config.cloudflareApiToken",
  CLOUDFLARE_ACCOUNT_ID: "domains.config.cloudflareAccountId",
  RESEND_API_KEY: "domains.config.resendApiKey",
  RESEND_REGION: "domains.config.resendRegion",
};

/** Lists Domains and lets the Owner add one from a Cloudflare zone. Adding records the Domain only. */
export function DomainsPage() {
  const { t } = useI18n();
  const [domains, setDomains] = useState<DomainSummary[] | null>(null);
  const [zones, setZones] = useState<ZoneSummary[] | null>(null);
  const [missingSettings, setMissingSettings] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [zoneId, setZoneId] = useState("");
  const [sending, setSending] = useState(true);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<MessageKey | null>(null);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const domainList = await api<DomainListResponse>("/domains");
      setDomains(domainList.domains);
      try {
        const zoneList = await api<ZoneListResponse>("/zones");
        setZones(zoneList.zones);
        setMissingSettings(null);
      } catch (error: unknown) {
        if (error instanceof ApiError && error.code === "instance_misconfigured") {
          setZones([]);
          setMissingSettings(error.settings);
          return;
        }
        throw error;
      }
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === "instance_misconfigured") {
        setDomains([]);
        setZones([]);
        setMissingSettings(error.settings);
        return;
      }
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addDomain() {
    setAdding(true);
    setAddError(null);
    try {
      await api<DomainSummary>("/domains", { method: "POST", body: JSON.stringify({ zoneId, sending }) });
      setZoneId("");
      setSending(true);
      await load();
    } catch (error: unknown) {
      const code = error instanceof ApiError ? error.code : "";
      setAddError(code === "not_a_zone" || code === "domain_exists" ? `domains.error.${code}` : "domains.error.add");
    } finally {
      setAdding(false);
    }
  }

  return (
    <>
      <h1>{t("domains.title")}</h1>
      {!domains && !loadError ? <p>{t("common.loading")}</p> : null}
      {loadError ? <p className="error">{t("domains.error.load")}</p> : null}
      {missingSettings ? (
        <section className="notice">
          <h2>{t("domains.config.title")}</h2>
          <p>{t("domains.config.lead")}</p>
          <ul>
            {missingSettings.map((setting) => (
              <li key={setting}>{settingExplanation[setting] ? t(settingExplanation[setting]) : setting}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {zones && !missingSettings ? (
        <form
          className="add-domain"
          onSubmit={(event) => {
            event.preventDefault();
            void addDomain();
          }}
        >
          <label>
            {t("domains.add.zone")}
            <select value={zoneId} onChange={(event) => setZoneId(event.target.value)} required>
              <option value="">{t("domains.add.zonePlaceholder")}</option>
              {zones.map((zone) => (
                <option key={zone.id} value={zone.id} disabled={zone.added}>
                  {zone.added ? `${zone.name} — ${t("domains.add.already")}` : zone.name}
                </option>
              ))}
            </select>
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={sending} onChange={(event) => setSending(event.target.checked)} />
            {t("domains.add.sending")}
          </label>
          <button type="submit" className="primary" disabled={adding || zoneId === ""}>
            {adding ? t("domains.add.submitting") : t("domains.add.submit")}
          </button>
          {addError ? <p className="error">{t(addError)}</p> : null}
        </form>
      ) : null}
      {domains && domains.length === 0 ? <p>{t("domains.empty")}</p> : null}
      {domains && domains.length > 0 ? (
        <ul className="domain-list">
          {domains.map((domain) => (
            <li key={domain.id} className="domain-row">
              <Link className="domain-name" to={`/domains/${domain.id}`}>
                {domain.name}
              </Link>
              <span className="domain-statuses">
                <span>
                  {t("domains.sending")}: <strong>{t(sendingStatusKey(domain.sending.status))}</strong>
                </span>
                <span>
                  {t("domains.receiving")}: <strong>{t(receivingStatusKey(domain.receiving.status))}</strong>
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
