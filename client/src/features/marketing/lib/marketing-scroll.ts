export interface SplitHref {
  path: string;
  /** Without the leading "#"; "" when there is none. */
  hash: string;
}

/** "/#story" becomes { path: "/", hash: "story" }. */
export function splitHref(href: string): SplitHref {
  const at = href.indexOf("#");
  if (at === -1) return { path: href, hash: "" };
  return { path: href.slice(0, at), hash: href.slice(at + 1) };
}

/** Scrolls to the element a hash names, or to the top when there is no hash or no such element. */
export function scrollToHash(hash: string, doc: Document = document, win: Window = window): void {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  let target: HTMLElement | null = null;
  if (raw) {
    try {
      target = doc.getElementById(decodeURIComponent(raw));
    } catch {
      // A malformed escape such as "#%": treat it as no anchor and go to the top.
      target = null;
    }
  }
  if (target) target.scrollIntoView();
  else win.scrollTo(0, 0);
}
