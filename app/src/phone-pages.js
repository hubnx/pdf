// A swipe through history can leave a filled PDF without asking first.
if (document.documentElement.hasAttribute("data-phone")) {
  document.addEventListener("click", event => {
    if (event.defaultPrevented) return;
    const link = event.target.closest?.("a[href]");
    // The phone's custom scheme and mail links can both have a null origin.
    if (!link || link.protocol !== location.protocol || link.host !== location.host) return;
    event.preventDefault();
    if (link.getAttribute("aria-disabled") === "true") return;
    location.replace(link.href);
  });

  // Only the reader listens for files opened in another app.
  if (!document.getElementById("app")) {
    document.addEventListener("phone-back", event => {
      event.preventDefault();
      location.replace("/");
    });
    // Android resumes after a new intent even when split screen kept the page visible.
    function returnWhenVisible() {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("resume", returnWhenVisible);
      document.removeEventListener("visibilitychange", returnWhenVisible);
      location.replace("/");
    }
    document.addEventListener("resume", returnWhenVisible);
    document.addEventListener("visibilitychange", returnWhenVisible);
  }
}
