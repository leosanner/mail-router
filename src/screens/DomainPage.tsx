import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { DomainDetail, SetupChange, SetupPlan } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/catalogues";
import { api, ApiError } from "../lib/api";
import { Addresses } from "./Addresses";
import { Removal } from "./Removal";
import { receivingStatusKey, sendingStatusKey } from "./receiving-status";

const planText: Record<string, MessageKey> = {
  "email_routing.create": "domains.plan.emailRouting.create",
  "email_routing.keep": "domains.plan.emailRouting.keep",
  "catch_all.create": "domains.plan.catchAll.create",
  "catch_all.keep": "domains.plan.catchAll.keep",
  "resend_domain.create": "domains.plan.resendDomain.create",
};

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
}

function changeText(change: SetupChange, t: (key: MessageKey) => string): string {
  const content = change.record?.content ?? "";
  if (change.kind === "dns" && change.action === "delete") return fill(t("domains.plan.dns.deleteMx"), { content });
  if (change.kind === "dns" && change.action === "change") return fill(t("domains.plan.dns.changeSpf"), { content });
  if (change.kind === "dns" && change.action === "keep") {
    const key = change.record?.type === "MX" ? "domains.plan.dns.keepMx" : "domains.plan.dns.keepSpf";
    return fill(t(key), { content });
  }
  if (change.kind === "dmarc" && change.action === "create") return t("domains.plan.dmarc.create");
  if (change.kind === "dmarc") return fill(t("domains.plan.dmarc.keep"), { content });
  if (change.kind === "catch_all" && change.action === "change" && change.catchAll?.type === "forward") {
    return fill(t("domains.plan.catchAll.changeForward"), { target: change.catchAll.value.join(", ") });
  }
  if (change.kind === "catch_all" && change.action === "change") return t("domains.plan.catchAll.changeOther");
  if (change.kind === "resend") {
    const key =
      change.action === "change"
        ? "domains.plan.resend.change"
        : change.action === "keep"
          ? "domains.plan.resend.keep"
          : "domains.plan.resend.create";
    return fill(t(key), { type: change.record?.type ?? "", name: change.record?.name ?? "", content });
  }
  const key = planText[`${change.kind}.${change.action}`];
  return key ? t(key) : change.id;
}

/** One Domain: live Receiving status, the setup plan and Apply. Check again reads Cloudflare once more. */
export function DomainPage() {
  const { domainId = "" } = useParams();
  const { t } = useI18n();
  const [domain, setDomain] = useState<DomainDetail | null>(null);
  const [plan, setPlan] = useState<SetupPlan | null>(null);
  const [missingSettings, setMissingSettings] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState<MessageKey | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [confirmed, setConfirmed] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoadError(null);
    setMissingSettings(null);
    try {
      const [detail, setupPlan] = await Promise.all([
        api<DomainDetail>(`/domains/${domainId}`),
        api<SetupPlan>(`/domains/${domainId}/setup-plan`),
      ]);
      setDomain(detail);
      setPlan(setupPlan);
      setConfirmed([]);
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

  async function setRejectUnmatched(rejectUnmatched: boolean) {
    const updated = await api<DomainDetail>(`/domains/${domainId}`, {
      method: "PATCH",
      body: JSON.stringify({ rejectUnmatched }),
    });
    setDomain(updated);
  }

  async function apply() {
    setApplying(true);
    setSetupError(null);
    try {
      const updated = await api<DomainDetail>(`/domains/${domainId}/setup`, {
        method: "POST",
        body: JSON.stringify({ confirm: confirmed }),
      });
      setDomain(updated);
      setPlan(await api<SetupPlan>(`/domains/${domainId}/setup-plan`));
    } catch (error: unknown) {
      setSetupError(error instanceof ApiError && error.detail ? error.detail : t("domains.error.setup"));
    } finally {
      setApplying(false);
    }
  }

  async function checkAgain() {
    setSetupError(null);
    try {
      setDomain(await api<DomainDetail>(`/domains/${domainId}/check`, { method: "POST" }));
    } catch (error: unknown) {
      setSetupError(error instanceof ApiError && error.detail ? error.detail : t("domains.error.setup"));
    }
  }

  async function retrySending() {
    setApplying(true);
    setSetupError(null);
    try {
      const updated = await api<DomainDetail>(`/domains/${domainId}/sending`, {
        method: "POST",
        body: JSON.stringify({ confirm: confirmed }),
      });
      setDomain(updated);
      setPlan(await api<SetupPlan>(`/domains/${domainId}/setup-plan`));
    } catch (error: unknown) {
      setSetupError(error instanceof ApiError && error.detail ? error.detail : t("domains.error.setup"));
    } finally {
      setApplying(false);
    }
  }

  const changes = plan?.changes ?? [];
  const unverified = domain?.sending.records.filter((record) => record.status !== "verified") ?? [];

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
              {t("domains.sending")}: <strong>{t(sendingStatusKey(domain.sending.status))}</strong>
            </span>
            <span>
              {t("domains.receiving")}: <strong>{t(receivingStatusKey(domain.receiving.status))}</strong>
            </span>
            <button type="button" onClick={() => void checkAgain()}>
              {t("domains.checkAgain")}
            </button>
          </p>
          {domain.sending.error ? <p className="error">{domain.sending.error}</p> : null}
          {unverified.length > 0 ? (
            <section>
              <h2>{t("domains.sending.records")}</h2>
              <ul>
                {unverified.map((record) => (
                  <li key={`${record.type}:${record.name}`}>
                    {record.type} {record.name} — {record.status}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {domain.sendingRequested && (domain.sending.status === "not_set_up" || domain.sending.status === "failed") ? (
            <button type="button" disabled={applying} onClick={() => void retrySending()}>
              {applying ? t("domains.sending.retrying") : t("domains.sending.retry")}
            </button>
          ) : null}
          {plan ? (
            <section>
              <h2>{t("domains.plan.title")}</h2>
              {plan.sending ? (
                <p>
                  {fill(t(plan.sending.regionDiffers ? "domains.sending.regionDiffers" : "domains.sending.region"), {
                    region: plan.sending.region,
                  })}
                </p>
              ) : null}
              <ul className="plan">
                {changes.map((change) => (
                  <li key={change.id}>
                    {change.requiresConfirmation ? (
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={confirmed.includes(change.id)}
                          onChange={(event) =>
                            setConfirmed((current) =>
                              event.target.checked ? [...current, change.id] : current.filter((id) => id !== change.id),
                            )
                          }
                        />
                        {changeText(change, t)}
                      </label>
                    ) : (
                      changeText(change, t)
                    )}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="primary"
                disabled={applying || changes.some((change) => change.requiresConfirmation && !confirmed.includes(change.id))}
                onClick={() => void apply()}
              >
                {applying ? t("domains.plan.applying") : t("domains.plan.apply")}
              </button>
              {setupError ? <p className="error">{setupError}</p> : null}
            </section>
          ) : null}
          <Addresses
            domainId={domain.id}
            domainName={domain.name}
            rejectUnmatched={domain.rejectUnmatched}
            onRejectUnmatched={setRejectUnmatched}
          />
          <Removal domainId={domain.id} domainName={domain.name} />
        </>
      ) : null}
    </>
  );
}
