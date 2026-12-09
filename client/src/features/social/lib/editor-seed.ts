/**
 * Seeds a contentEditable with saved HTML once, even when the element is not mounted yet.
 * The editor lives in a portalled dialog, so on the commit that opens it (a general post) the node does not exist when
 * the effect that loads the post runs. `request` applies at once when the node is there, otherwise on `attach`.
 * It applies exactly once per request, so later renders and the user's typing are never overwritten.
 */
export interface EditorSeed {
  /** Load `html` into the editor, then call `onApplied` (so the caller can read the DOM back for baselines/preview). */
  request: (html: string, onApplied: () => void) => void;
  /** Ref callback for the editable element (null on unmount). */
  attach: (el: HTMLElement | null) => void;
  /** Drops a request that has not been applied yet. */
  cancel: () => void;
}

export function createEditorSeed(): EditorSeed {
  let el: HTMLElement | null = null;
  let pending: { html: string; onApplied: () => void } | null = null;

  const flush = () => {
    if (!el || !pending) return;
    const { html, onApplied } = pending;
    pending = null;
    el.innerHTML = html;
    onApplied();
  };

  return {
    request(html, onApplied) {
      pending = { html, onApplied };
      flush();
    },
    attach(next) {
      el = next;
      flush();
    },
    cancel() {
      pending = null;
    },
  };
}
