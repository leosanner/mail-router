import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { MessageListResponse, MessageSummary } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import { api } from "../lib/api";
import { formatListDate } from "../lib/format";

/** The list's filters live in the URL, so a filtered view can be reloaded and linked to. */
function listQuery(params: URLSearchParams, cursor: string | null): string {
  const query = new URLSearchParams();
  for (const name of ["view", "domain", "address", "unread", "archived", "q"]) {
    const value = params.get(name);
    if (value) query.set(name, value);
  }
  if (cursor) query.set("cursor", cursor);
  return query.toString();
}

/**
 * Every Message across Domains and Addresses, newest first, page by page; or, with
 * `view=unmatched`, the Unmatched messages (of one Domain with `domain`).
 */
export function InboxPage() {
  const { t, language } = useI18n();
  const [params] = useSearchParams();
  const unmatched = params.get("view") === "unmatched";
  const paramsKey = listQuery(params, null);
  const [messages, setMessages] = useState<MessageSummary[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(
    async (cursor: string | null) => {
      const body = await api<MessageListResponse>(`/messages?${listQuery(new URLSearchParams(paramsKey), cursor)}`);
      setMessages((current) => (cursor && current ? [...current, ...body.messages] : body.messages));
      setNextCursor(body.nextCursor);
    },
    [paramsKey],
  );

  useEffect(() => {
    setMessages(null);
    setError(false);
    void load(null).catch(() => setError(true));
  }, [load]);

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      await load(nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <>
      <h1>{unmatched ? t("inbox.unmatched.title") : t("inbox.title")}</h1>
      {unmatched ? <p>{t("inbox.unmatched.lead")}</p> : null}
      {error ? <p className="error">{t("inbox.error")}</p> : null}
      {!messages && !error ? <p>{t("inbox.loading")}</p> : null}
      {messages && messages.length === 0 ? <p className="empty-state">{t(unmatched ? "inbox.unmatched.empty" : "inbox.empty")}</p> : null}
      {messages && messages.length > 0 ? (
        <ul className="message-list">
          {messages.map((message) => (
            <li key={message.id} className={message.read ? "message-row" : "message-row unread"}>
              <Link to={`/messages/${message.id}`} className="message-link">
                <span className="message-from">
                  {message.from.name || message.from.address || t("inbox.unknownSender")}
                </span>
                <span className="message-subject">{message.subject || t("inbox.noSubject")}</span>
                <span className="message-snippet">{message.snippet}</span>
                <span className="message-meta">
                  <span className="message-recipient">{message.recipient}</span>
                  <time dateTime={message.receivedAt}>
                    {message.hasAttachments ? (
                      <span className="attachment-flag" title={t("inbox.hasAttachments")} aria-label={t("inbox.hasAttachments")}>
                        📎{" "}
                      </span>
                    ) : null}
                    {formatListDate(message.receivedAt, language)}
                  </time>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {nextCursor ? (
        <button type="button" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? t("inbox.loading") : t("inbox.loadMore")}
        </button>
      ) : null}
    </>
  );
}
