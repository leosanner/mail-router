import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { MessageListResponse, MessageSummary } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import { api } from "../lib/api";
import { formatListDate } from "../lib/format";

/** Every Message across Domains and Addresses, newest first, page by page. */
export function InboxPage() {
  const { t, language } = useI18n();
  const [messages, setMessages] = useState<MessageSummary[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async (cursor: string | null) => {
    const query = new URLSearchParams();
    if (cursor) query.set("cursor", cursor);
    const body = await api<MessageListResponse>(`/messages?${query.toString()}`);
    setMessages((current) => (cursor && current ? [...current, ...body.messages] : body.messages));
    setNextCursor(body.nextCursor);
  }, []);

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
      <h1>{t("inbox.title")}</h1>
      {error ? <p className="error">{t("inbox.error")}</p> : null}
      {!messages && !error ? <p>{t("inbox.loading")}</p> : null}
      {messages && messages.length === 0 ? <p className="empty-state">{t("inbox.empty")}</p> : null}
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
                  <time dateTime={message.receivedAt}>{formatListDate(message.receivedAt, language)}</time>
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
