import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { MessageDetail } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import type { MessageKey } from "../i18n/catalogues";
import { api, ApiError } from "../lib/api";
import { formatDateTime, formatMailbox, formatMailboxes } from "../lib/format";

/** One Message: its headers and body. */
export function MessageView() {
  const { messageId = "" } = useParams();
  const { t, language } = useI18n();
  const [message, setMessage] = useState<MessageDetail | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => {
    setMessage(null);
    setError(null);
    api<MessageDetail>(`/messages/${messageId}`)
      .then(setMessage)
      .catch((caught: unknown) =>
        setError(caught instanceof ApiError && caught.code === "not_found" ? "message.notFound" : "message.error"),
      );
  }, [messageId]);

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
          </dl>
          {message.text ? <pre className="message-text">{message.text}</pre> : <p>{t("message.emptyBody")}</p>}
        </article>
      ) : null}
    </>
  );
}
