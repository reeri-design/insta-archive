/**
 * Arrow keys step through an item's media (slides or Reel frames) in the
 * media viewer, in Details and in Focus. Only a plain ← or →: with a modifier
 * the browser keeps it (Alt/⌘ + arrow is history navigation), and inside a
 * video or a text field the key keeps its own meaning (seeking, moving the caret).
 */
export type ArrowKeyEvent = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  target: { tagName?: string; isContentEditable?: boolean } | null;
};

/** Elements whose arrow keys must keep their normal behaviour. */
const OWN_ARROW_KEYS = new Set(["VIDEO", "AUDIO", "INPUT", "TEXTAREA", "SELECT"]);

/** The fields arrowStep reads, from a DOM or React keyboard event. */
export function arrowKeyEventOf(event: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; target: unknown }): ArrowKeyEvent {
  const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
  return {
    key: event.key, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey,
    target: target ? { ...(target.tagName !== undefined && { tagName: target.tagName }), ...(target.isContentEditable !== undefined && { isContentEditable: target.isContentEditable }) } : null,
  };
}

/** -1 for the previous item, 1 for the next, 0 when the key is not ours to handle. */
export function arrowStep(event: ArrowKeyEvent): -1 | 0 | 1 {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return 0;
  const target = event.target;
  if (target && (OWN_ARROW_KEYS.has(target.tagName?.toUpperCase() ?? "") || target.isContentEditable)) return 0;
  if (event.key === "ArrowRight") return 1;
  if (event.key === "ArrowLeft") return -1;
  return 0;
}
