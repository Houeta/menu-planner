/**
 * Copying text to the clipboard from a page that is not on HTTPS.
 *
 * `navigator.clipboard` only exists in a SECURE CONTEXT. This app is reached over
 * plain http on a LAN name (`http://app.menu-planner.orb.local`), so the whole API
 * is `undefined` there — which is why both copy buttons on the shopping list did
 * nothing at all, silently, while working perfectly on `localhost`.
 *
 * So the modern API is tried first and the deprecated `execCommand('copy')` is kept
 * as the fallback. It is deprecated, not removed, and it is the only thing that
 * works over http in every current browser.
 */

/**
 * Selects the whole of a textarea, on every browser that matters.
 *
 * `element.focus()` is the load-bearing line, not a nicety: `execCommand('copy')`
 * copies the DOCUMENT's selection, and a selection inside a field that never
 * received focus is not it. Without the focus call the fallback ran, threw nothing,
 * and copied an empty string — which is exactly as useless as the bug it replaced.
 *
 * `setSelectionRange` is what actually selects a textarea's contents; the Range
 * dance above it is the documented iOS Safari workaround, which ignores plain
 * `select()` on a field it considers read-only.
 */
function selectAll(element: HTMLTextAreaElement): void {
  element.contentEditable = 'true';
  element.readOnly = false;
  element.focus({ preventScroll: true });

  const range = document.createRange();
  range.selectNodeContents(element);

  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);

  element.select();
  element.setSelectionRange(0, element.value.length);
}

function copyWithExecCommand(text: string): boolean {
  const previouslyFocused = document.activeElement;

  const area = document.createElement('textarea');
  area.value = text;
  // Off-screen but focusable: `display: none` would make the selection impossible.
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  // 16px stops iOS zooming the viewport when the field takes focus.
  area.style.fontSize = '16px';
  area.setAttribute('aria-hidden', 'true');

  document.body.append(area);

  try {
    selectAll(area);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    window.getSelection()?.removeAllRanges();
    // Taking focus off the page and not giving it back strands a keyboard user.
    if (previouslyFocused instanceof HTMLElement) {
      previouslyFocused.focus({ preventScroll: true });
    }
  }
}

/** Copies `text`, reporting whether it actually landed on the clipboard. */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (window.isSecureContext && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or a hostile embedding: the fallback may still work.
    }
  }

  return copyWithExecCommand(text);
}
