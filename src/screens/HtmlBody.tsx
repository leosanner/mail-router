import { useEffect, useState } from "react";
import type { MessageHtml } from "../../shared/api-types";
import { useI18n } from "../i18n/I18nProvider";
import { api, apiBlob } from "../lib/api";

const INLINE_PART = /\/api(\/messages\/[\w-]+\/attachments\/[\w-]+\/inline)/g;

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * The frame cannot send the Owner's token, so inline (`cid:`) parts are fetched here, signed in,
 * and handed to it as data URLs.
 */
async function withInlineParts(html: string): Promise<string> {
  const paths = [...new Set([...html.matchAll(INLINE_PART)].map((match) => match[1]!))];
  const urls = new Map<string, string>();
  await Promise.all(
    paths.map(async (path) => {
      try {
        urls.set(path, await dataUrl(await apiBlob(path)));
      } catch {
        urls.set(path, "");
      }
    }),
  );
  return html.replace(INLINE_PART, (_, path: string) => urls.get(path) ?? "");
}

/** The frame's own document: a CSP that blocks anything the sanitiser missed, and links open outside. */
function frameDocument(html: string, loadImages: boolean): string {
  const remote = loadImages ? " https: http:" : "";
  const csp = `default-src 'none'; img-src data:${remote}; style-src 'unsafe-inline'${remote}; font-src data:${remote}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{margin:0;padding:1rem;font-family:system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`;
}

/**
 * A Message's HTML body in a sandboxed frame: no scripts, no same-origin access to the app.
 * Remote images stay blocked until the Owner loads them for this Message.
 */
export function HtmlBody({ messageId }: { messageId: string }) {
  const { t } = useI18n();
  const [loadImages, setLoadImages] = useState(false);
  const [document, setDocument] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let current = true;
    setError(false);
    api<MessageHtml>(`/messages/${messageId}/html${loadImages ? "?images=1" : ""}`)
      .then((body) => withInlineParts(body.html))
      .then((html) => {
        if (current) setDocument(frameDocument(html, loadImages));
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [messageId, loadImages]);

  return (
    <section className="message-html">
      {loadImages ? null : (
        <p className="hint message-images">
          {t("message.images.blocked")}{" "}
          <button type="button" onClick={() => setLoadImages(true)}>
            {t("message.images.load")}
          </button>
        </p>
      )}
      {error ? <p className="error">{t("message.html.error")}</p> : null}
      {document ? (
        <iframe
          title={t("message.html.title")}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          srcDoc={document}
        />
      ) : null}
    </section>
  );
}
