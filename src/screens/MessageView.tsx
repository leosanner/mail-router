import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { MessageDetail, UpdateMessagesRequest } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/catalogues";
import { api, apiBlob, ApiError } from "../lib/api";
import { fill, formatDateTime, formatMailbox, formatMailboxes, formatSize } from "../lib/format";
import { HtmlBody } from "./HtmlBody";
import { useInboxNavigation } from "./MailLayout";

/** One Message: its headers and body. */
export function MessageView() {
  const { messageId = "" } = useParams();
  const { t, language } = useI18n();
  const [message, setMessage] = useState<MessageDetail | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [updateError, setUpdateError] = useState(false);
  const { refresh } = useInboxNavigation();

  useEffect(() => {
    setMessage(null);
    setError(null);
    api<MessageDetail>(`/messages/${messageId}`)
      .then((detail) => {
        setMessage(detail);
        refresh();
      })
      .catch((caught: unknown) =>
        setError(caught instanceof ApiError && caught.code === "not_found" ? "message.notFound" : "message.error"),
      );
  }, [messageId, refresh]);

  async function change(state: Omit<UpdateMessagesRequest, "ids">) {
    if (!message) return;
    setUpdateError(false);
    try {
      const body: UpdateMessagesRequest = { ids: [message.id], ...state };
      await api("/messages", { method: "PATCH", body: JSON.stringify(body) });
      setMessage({ ...message, ...state });
      refresh();
    } catch {
      setUpdateError(true);
    }
  }

  return (
    <>
      <p>
        <Link to="/">{t("message.back")}</Link>
      </p>
      {error ? <p className="error">{t(error)}</p> : null}
      {!message && !error ? <p>{t("common.loading")}</p> : null}
      {message ? (
        <article className="message">
          <h1>{message.subject || t("inbox.noSubject")}</h1>
          <div className="message-actions">
            <button type="button" onClick={() => void change({ read: !message.read })}>
              {message.read ? t("message.markUnread") : t("message.markRead")}
            </button>
            <button type="button" onClick={() => void change({ archived: !message.archived })}>
              {message.archived ? t("message.unarchive") : t("message.archive")}
            </button>
            {message.archived ? <span className="hint">{t("message.archived")}</span> : null}
          </div>
          {updateError ? <p className="error">{t("message.updateError")}</p> : null}
          <dl className="message-headers">
            <dt>{t("message.from")}</dt>
            <dd>{message.from.address ? formatMailbox(message.from) : t("inbox.unknownSender")}</dd>
            {message.to.length > 0 ? (
              <>
                <dt>{t("message.to")}</dt>
                <dd>{formatMailboxes(message.to)}</dd>
              </>
            ) : null}
            {message.cc.length > 0 ? (
              <>
                <dt>{t("message.cc")}</dt>
                <dd>{formatMailboxes(message.cc)}</dd>
              </>
            ) : null}
            {message.replyTo.length > 0 ? (
              <>
                <dt>{t("message.replyTo")}</dt>
                <dd>{formatMailboxes(message.replyTo)}</dd>
              </>
            ) : null}
            <dt>{t("message.date")}</dt>
            <dd>{formatDateTime(message.sentAt ?? message.receivedAt, language)}</dd>
            <dt>{t("message.receivedAt")}</dt>
            <dd>{message.recipient}</dd>
            <dt>{t("message.auth.title")}</dt>
            <dd className="message-auth">
              {(["spf", "dkim", "dmarc"] as const).map((method) => (
                <span key={method}>
                  {method.toUpperCase()}: {message.authentication[method] ?? t("message.auth.unavailable")}
                </span>
              ))}
            </dd>
          </dl>
          {message.authentication.dmarc !== "pass" ? (
            <p className="notice warning" role="alert">
              {t(message.authentication.dmarc === null ? "message.auth.unavailableWarning" : "message.auth.dmarcWarning")}
            </p>
          ) : null}
          <ForwardNotices message={message} />
          {message.hasHtml ? (
            <HtmlBody messageId={message.id} />
          ) : message.text ? (
            <pre className="message-text">{message.text}</pre>
          ) : (
            <p>{t("message.emptyBody")}</p>
          )}
          <Attachments message={message} />
        </article>
      ) : null}
    </>
  );
}

/** Says which Forwarding destinations did not get a copy, and why. */
function ForwardNotices({ message }: { message: MessageDetail }) {
  const { t } = useI18n();
  const missed = message.forwards.filter((forward) => forward.outcome !== "forwarded");
  const forwarded = message.forwards.filter((forward) => forward.outcome === "forwarded");
  if (message.forwards.length === 0) return null;
  return (
    <div className="message-notices">
      {missed.map((forward) => (
        <p key={forward.destination} className="notice warning" role="status">
          {fill(t(forward.outcome === "skipped_unverified" ? "message.forward.skipped" : "message.forward.failed"), {
            destination: forward.destination,
            reason: forward.reason ?? "",
          })}
        </p>
      ))}
      {forwarded.length > 0 ? (
        <p className="hint">
          {fill(t("message.forward.forwarded"), {
            destinations: forwarded.map((forward) => forward.destination).join(", "),
          })}
        </p>
      ) : null}
    </div>
  );
}

/** The Message's Attachments; inline parts already show inside the HTML body. */
function Attachments({ message }: { message: MessageDetail }) {
  const { t, language } = useI18n();
  const [error, setError] = useState(false);
  const files = message.attachments.filter((attachment) => !attachment.inline);
  if (files.length === 0) return null;

  async function download(attachmentId: string, filename: string) {
    setError(false);
    try {
      const url = URL.createObjectURL(await apiBlob(`/messages/${message.id}/attachments/${attachmentId}`));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError(true);
    }
  }

  return (
    <section className="message-attachments">
      <h2>{t("message.attachments.title")}</h2>
      <ul>
        {files.map((attachment) => (
          <li key={attachment.id}>
            <span className="attachment-name">{attachment.filename}</span>
            <span className="hint">
              {attachment.contentType} · {formatSize(attachment.size, language)}
            </span>
            <button type="button" onClick={() => void download(attachment.id, attachment.filename)}>
              {t("message.attachments.download")}
            </button>
          </li>
        ))}
      </ul>
      {error ? <p className="error">{t("message.attachments.error")}</p> : null}
    </section>
  );
}
