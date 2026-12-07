/**
 * Makes an inbound HTML body safe to show in the app's sandboxed frame. The frame itself runs
 * no scripts and has no access to the app (the app adds a CSP too); this pass removes active
 * content and, unless the Owner asked to load them, every remote resource, so opening a
 * Message tells the sender nothing.
 */
export type SanitizeOptions = {
  /** Keep http(s) images and other remote resources. */
  loadRemote: boolean;
  /** The URL a `cid:` reference resolves to, or null when the Message has no such part. */
  resolveCid: (contentId: string) => string | null;
};

/** Removed with everything inside them. */
const REMOVED = [
  "script",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "link",
  "meta",
  "base",
  "input",
  "button",
  "select",
  "textarea",
  "option",
  "svg",
  "math",
  "template",
  "portal",
  "audio",
  "video",
  "source",
  "track",
  "noembed",
  "noscript",
  "noframes",
  "xmp",
  "plaintext",
  "listing",
];

/** Removed, keeping what they contain. */
const UNWRAPPED = ["form", "fieldset"];

const URL_ATTRIBUTES = new Set([
  "href",
  "src",
  "srcset",
  "action",
  "formaction",
  "background",
  "poster",
  "lowsrc",
  "dynsrc",
  "data",
  "cite",
  "longdesc",
  "ping",
  "xlink:href",
  "manifest",
  "codebase",
  "usemap",
]);

const LINK_SCHEMES = /^(https?:|mailto:|tel:|#)/i;

function cidOf(url: string): string | null {
  const match = url.trim().match(/^cid:(.+)$/i);
  return match ? decodeURIComponent(match[1]!).replace(/^<|>$/g, "").trim() : null;
}

function isRemote(url: string): boolean {
  return /^(https?:)?\/\//i.test(url.trim());
}

function isImageData(url: string): boolean {
  return /^data:image\/(png|gif|jpe?g|webp|bmp);/i.test(url.trim());
}

/** What a resource URL (image, background) becomes, or null to drop it. */
function resourceUrl(url: string, options: SanitizeOptions): string | null {
  const cid = cidOf(url);
  if (cid) return options.resolveCid(cid);
  if (isImageData(url)) return url.trim();
  if (isRemote(url) && options.loadRemote) return url.trim();
  return null;
}

/** Decodes CSS escapes (`u\\72 l(` is `url(`), so the checks below see what the browser sees. */
function unescapeCss(css: string): string {
  return css
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\\(.)/g, "$1");
}

/** CSS with no imports, no scripting hooks, and only the `url()`s the options allow. */
export function sanitizeCss(css: string, options: SanitizeOptions): string {
  return unescapeCss(css)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(-webkit-)?image-set\([^)]*\)/gi, "none")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/expression\s*\(/gi, "(")
    .replace(/(behavior|-moz-binding)\s*:[^;}]*/gi, "")
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_, _quote: string, url: string) => {
      const kept = resourceUrl(url, options);
      return kept ? `url("${kept.replace(/["\\\n]/g, "")}")` : "none";
    })
    .replace(/@import/gi, "")
    .replace(/javascript:/gi, "");
}

export async function sanitizeHtml(html: string, options: SanitizeOptions): Promise<string> {
  let styleText = "";
  const rewriter = new HTMLRewriter()
    .onDocument({
      comments(comment) {
        comment.remove();
      },
      doctype() {},
    })
    .on(REMOVED.join(","), {
      element(element) {
        element.remove();
      },
    })
    .on(UNWRAPPED.join(","), {
      element(element) {
        element.removeAndKeepContent();
      },
    })
    .on("style", {
      text(chunk) {
        styleText += chunk.text;
        if (chunk.lastInTextNode) {
          chunk.replace(sanitizeCss(styleText, options), { html: false });
          styleText = "";
        } else {
          chunk.remove();
        }
      },
    })
    .on("*", {
      element(element) {
        const names = [...element.attributes].map(([name]) => name.toLowerCase());
        for (const name of names) {
          const value = element.getAttribute(name) ?? "";
          if (name.startsWith("on") || name === "srcdoc" || name === "formaction" || name === "ping") {
            element.removeAttribute(name);
          } else if (name === "style") {
            element.setAttribute(name, sanitizeCss(value, options));
          } else if (name === "href" && (element.tagName === "a" || element.tagName === "area")) {
            if (LINK_SCHEMES.test(value.trim())) {
              element.setAttribute("target", "_blank");
              element.setAttribute("rel", "noopener noreferrer");
            } else {
              element.removeAttribute(name);
            }
          } else if (name === "src" || name === "background" || name === "poster") {
            const kept = resourceUrl(value, options);
            if (kept) element.setAttribute(name, kept);
            else element.removeAttribute(name);
          } else if (URL_ATTRIBUTES.has(name)) {
            element.removeAttribute(name);
          }
        }
      },
    });
  return rewriter.transform(new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })).text();
}
