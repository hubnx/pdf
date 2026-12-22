import type { PdfPageLink } from "../viewer/links.ts";

export function renderPageLinks(options: {
  container: HTMLElement;
  links: readonly PdfPageLink[];
  labels: {
    list: string;
    page: (pageNumber: number) => string;
    external: (url: string) => string;
  };
  onSelectPage: (pageNumber: number) => void;
  onRequestExternal: (url: string) => void;
}): { destroy(): void } {
  const { container, links, labels, onSelectPage, onRequestExternal } = options;
  if (links.length === 0) return { destroy() {} };

  const document = container.ownerDocument;
  const list = document.createElement("ul");
  list.setAttribute("aria-label", labels.list);
  const listeners = new AbortController();
  const { signal } = listeners;

  for (const link of links) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    if (link.kind === "internal") {
      const { targetPageNumber } = link;
      button.textContent = labels.page(targetPageNumber);
      button.addEventListener("click", () => onSelectPage(targetPageNumber), { signal });
    } else {
      const { url } = link;
      button.textContent = labels.external(url);
      button.style.overflowWrap = "anywhere";
      button.addEventListener("click", () => onRequestExternal(url), { signal });
    }
    item.append(button);
    list.append(item);
  }
  container.append(list);

  return {
    destroy() {
      listeners.abort();
      list.remove();
    },
  };
}
