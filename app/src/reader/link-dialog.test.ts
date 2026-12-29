// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { words } from "../words.ts";
import { askBeforeOpeningLink } from "./link-dialog.ts";

const ask = (url: string) => {
  askBeforeOpeningLink({ ownerDocument: document, url });
  return document.querySelector("dialog");
};

afterEach(() => document.body.replaceChildren());

test("Rule: a link shows its whole address and the site it really goes to, and opens apart from this page", () => {
  const dialog = ask("https://www.irs.gov@evil.example/w9?x=1")!;
  expect(dialog.querySelector("h2")!.textContent).toBe(words.reader.link.title("evil.example"));
  expect(dialog.querySelector(".link-address")!.textContent).toBe("https://www.irs.gov@evil.example/w9?x=1");
  const link = dialog.querySelector("a")!;
  expect(link.getAttribute("href")).toBe("https://www.irs.gov@evil.example/w9?x=1");
  expect(link.target).toBe("_blank");
  expect(link.rel).toBe("noopener noreferrer");
  dialog.querySelector("button")!.click();
  expect(document.querySelector("dialog")).toBeNull();
});

test("Rule: an email address names who it writes to, and never takes the PDF's place, as a mail program on the web would", () => {
  const dialog = ask("mailto:help@example.com?subject=Lease")!;
  expect(dialog.querySelector("h2")!.textContent).toBe(words.reader.link.emailTitle("help@example.com"));
  expect(dialog.querySelector("a")!.target).toBe("_blank");
});

test("Rule: an email address also names everyone in copy", () => {
  const dialog = ask("mailto:?to=help@example.com&subject=to=me&BCC=one@example.net&%63c=two@example.net&100%=x")!;
  expect(dialog.querySelector("h2")!.textContent).toBe(words.reader.link.emailTitle("help@example.com, one@example.net, two@example.net"));
});

test("Rule: nobody hides in an email address behind escapes, broken ones, or letters that can't be seen", () => {
  const heading = (url: string) => ask(url)!.querySelector("h2")!.textContent;
  expect(heading("mailto:alice%2Bhome@example.org?bcc=%62%6F%62%40%65%78%61%6D%70%6C%65%2E%6E%65%74&cc=c+d@example.net"))
    .toBe(words.reader.link.emailTitle("alice+home@example.org, bob@example.net, c+d@example.net"));
  document.body.replaceChildren();
  expect(heading("mailto:a&b@example.org?%62cc=%62ob%FF%@example.net")).toBe(words.reader.link.emailTitle("a&b@example.org, bob\uFFFD%@example.net"));
  document.body.replaceChildren();
  const unseen = "%E2%80%AE%C2%A0%E3%85%A4%0A";
  expect(heading(`mailto:Al%20Bo%20${unseen}moc.elpmaxe@bob`)).toBe(words.reader.link.emailTitle(`Al Bo ${unseen}moc.elpmaxe@bob`));
});

test("Rule: a link that could run code or read a file asks nothing and opens nothing", () => {
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x"]) expect(ask(url)).toBeNull();
});
