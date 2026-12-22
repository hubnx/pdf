export function createStatusRegion({ container }: { container: HTMLElement }) {
  const region = container.ownerDocument.createElement("div");
  region.setAttribute("role", "status");
  region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-atomic", "true");
  region.style.cssText = `
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  `;
  container.append(region);

  let destroyed = false;
  let pending: { message: string; timer: ReturnType<typeof setTimeout> } | undefined;

  function cancelPending() {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending = undefined;
  }

  function announce(message: string) {
    if (destroyed || pending?.message === message) return;
    cancelPending();
    if (message !== region.textContent || message === "") {
      region.textContent = message;
      return;
    }

    // Give screen readers a separate change to observe before repeating the same text.
    region.textContent = "";
    const timer = setTimeout(() => {
      pending = undefined;
      region.textContent = message;
    }, 0);
    pending = { message, timer };
  }

  function clear() {
    if (destroyed) return;
    cancelPending();
    region.textContent = "";
  }

  function destroy() {
    if (destroyed) return;
    clear();
    destroyed = true;
    region.remove();
  }

  return { announce, clear, destroy };
}
