import { openDialog } from "../shell/dialog.ts";
import { elementMaker } from "../shell/element.ts";
import { validateExternalLinkUrl } from "../viewer/links.ts";
import { words } from "../words.ts";

const text = words.reader.link;

/** Everyone an email link writes to. A PDF can put people in copy, or spell a name in escapes, so that the reader wouldn't notice. */
function recipientsOf({ pathname, search }: URL): string {
  // URLSearchParams reads escapes as a mail program does, all but the plus sign, which it takes for a space.
  const fields = new URLSearchParams(`to=${pathname.replaceAll("&", "%26")}&${search.slice(1)}`.replaceAll("+", "%2B"));
  const people = [...fields].filter(([name, person]) => /^(to|cc|bcc)$/i.test(name) && person !== "").map(([, person]) => person);
  // A letter that can't be seen, or that turns the ones after it around, stays an escape.
  return people.join(", ").replace(/(?! )[\p{Cc}\p{DI}\p{Z}]/gu, encodeURIComponent);
}

/** A link out of the PDF opens only after the person has seen its whole address, and the site it really goes to. */
export function askBeforeOpeningLink({ ownerDocument, url }: { ownerDocument: Document; url: string }): void {
  const href = validateExternalLinkUrl(url);
  if (href === null) return;
  const element = elementMaker(ownerDocument);
  const address = new URL(href);
  const isEmail = address.protocol === "mailto:";
  const cancelButton = element("button", { type: "button", class: "button-secondary" }, words.cancel);
  // The person clicks the link itself, so the browser opens it and no pop-up blocker gets in the way. An email goes to a tab of
  // its own as well: a mail program on the web would take the place of the PDF.
  const openLink = element("a", { class: "button-primary", href, rel: "noopener noreferrer", target: "_blank" }, text.open);
  const dialog = openDialog({
    ownerDocument, title: isEmail ? text.emailTitle(recipientsOf(address)) : text.title(address.host),
    body: [element("p", { class: "link-address" }, href), element("div", { class: "dialog-actions" }, cancelButton, openLink)],
  });
  cancelButton.addEventListener("click", dialog.close);
  openLink.addEventListener("click", dialog.close);
}
