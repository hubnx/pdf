// A swipe through history can leave a filled PDF without asking first.
if (document.documentElement.hasAttribute("data-phone")) {
  document.addEventListener("click", event => {
    if (event.defaultPrevented) return;
    const link = event.target.closest?.("a[href]");
    // The phone's custom scheme and mail links can both have a null origin.
    if (!link || link.protocol !== location.protocol || link.host !== location.host) return;
    event.preventDefault();
    location.replace(link.href);
  });

  // Only the reader listens for files opened in another app.
  if (!document.getElementById("app")) {
    document.addEventListener("phone-back", event => {
      event.preventDefault();
      location.replace("/");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") location.replace("/");
    });
  }
}
