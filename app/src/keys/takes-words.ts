/** Whether a paste there belongs to the person's typing: a field, or anything in a dialog. */
export const takesWords = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("dialog, input, textarea, [contenteditable]:not([contenteditable=false])") !== null;
