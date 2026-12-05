import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { DomainDetail, SetupChange, SetupPlan } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/catalogues";
import { api, ApiError } from "../lib/api";
import { receivingStatusKey } from "./receiving-status";

const planText: Record<string, MessageKey> = {
  "email_routing.create": "domains.plan.emailRouting.create",
  "email_routing.keep": "domains.plan.emailRouting.keep",
  "catch_all.create": "domains.plan.catchAll.create",
  "catch_all.keep": "domains.plan.catchAll.keep",
};

function changeText(change: SetupChange, t: (key: MessageKey) => string): string {
  const key = planText[`${change.kind}.${change.action}`];
  return key ? t(key) : change.id;
}

/** One Domain: live Receiving status, the setup plan and Apply. Check again reads Cloudflare once more. */
export function DomainPage() {
  const { domainId = "" } = useParams();
  const { t } = useI18n();
  const [domain, setDomain] = useState<DomainDetail | null>(null);
  const [plan, setPlan] = useState<SetupChange[] | null>(null);
  const [missingSettings, setMissingSettings] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState<MessageKey | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    setMissingSettings(null);
    try {
      const [detail, setupPlan] = await Promise.all([
        api<DomainDetail>(`/domains/${domainId}`),
        api<SetupPlan>(`/domains/${domainId}/setup-plan`),
      ]);
      setDomain(detail);
      setPlan(setupPlan.changes);
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === "instance_misconfigured") {
        setMissingSettings(error.settings);
        return;
      }
      setLoadError(error instanceof ApiError && error.code === "not_found" ? "domains.error.notFound" : "domains.error.load");
    }
  }, [domainId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function apply() {
    setApplying(true);
    setSetupError(null);
    try {
      const updated = await api<DomainDetail>(`/domains/${domainId}/setup`, {
        method: "POST",
        body: JSON.stringify({ confirm: [] }),
      });
      setDomain(updated);
      const setupPlan = await api<SetupPlan>(`/domains/${domainId}/setup-plan`);
      setPlan(setupPlan.changes);
    } catch (error: unknown) {
      setSetupError(error instanceof ApiError && error.detail ? error.detail : t("domains.error.setup"));
    } finally {
      setApplying(false);
    }
  }

  return (
    <>
      <p>
        <Link to="/domains">{t("domains.back")}</Link>
      </p>
      <h1>{domain?.name ?? t("domains.title")}</h1>
      {loadError ? <p className="error">{t(loadError)}</p> : null}
      {missingSettings ? (
        <section className="notice">
          <h2>{t("domains.config.title")}</h2>
          <p>{t("domains.config.lead")}</p>
        </section>
      ) : null}
      {!domain && !loadError && !missingSettings ? <p>{t("common.loading")}</p> : null}
      {domain ? (
        <>
          <p className="domain-statuses">
            <span>
              {t("domains.sending")}: <strong>{t("domains.status.not_set_up")}</strong>
            </span>
            <span>
              {t("domains.receiving")}: <strong>{t(receivingStatusKey(domain.receiving.status))}</strong>
            </span>
            <button type="button" onClick={() => void load()}>
              {t("domains.checkAgain")}
            </button>
          </p>
          {plan ? (
            <section>
              <h2>{t("domains.plan.title")}</h2>
              <ul className="plan">
                {plan.map((change) => (
                  <li key={change.id}>{changeText(change, t)}</li>
                ))}
              </ul>
              <button type="button" className="primary" disabled={applying} onClick={() => void apply()}>
                {applying ? t("domains.plan.applying") : t("domains.plan.apply")}
              </button>
              {setupError ? <p className="error">{setupError}</p> : null}
            </section>
          ) : null}
        </>
      ) : null}
    </>
  );
}
