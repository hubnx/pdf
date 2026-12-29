import { elementMaker } from "../shell/element.ts";
import { makeIcon, type IconName } from "../shell/icons.ts";
import { stepZoom } from "../viewer/zoom.ts";
import type { PageView, PageViewState, Zoom } from "../viewer/page-view.ts";
import { words } from "../words.ts";

const namedZooms = ["automatic", "fit-width", "fit-page"] as const;
const percent = (zoom: number) => `${Math.round(zoom * 100)}%`;

export function makeToolbar({ ownerDocument, pageCount, getView, onShare, onSave }: {
  ownerDocument: Document;
  pageCount: number;
  getView: () => PageView;
  onShare: (() => void) | null;
  onSave: () => void;
}) {
  const element = elementMaker(ownerDocument);
  const iconButton = (icon: IconName, label: string, onClick: () => void) => {
    const button = element("button", { type: "button", class: "tool-button", "aria-label": label, title: label }, makeIcon({ ownerDocument, name: icon }));
    button.addEventListener("click", onClick);
    return button;
  };
  const text = words.reader;

  const pageField = element("input", {
    class: "page-field", type: "number", inputmode: "numeric", min: "1", max: String(pageCount), "aria-label": text.pageField,
  });
  const previous = iconButton("previous", text.previousPage, () => getView().goToPage(getView().getState().currentPage - 1));
  const next = iconButton("next", text.nextPage, () => getView().goToPage(getView().getState().currentPage + 1));
  const showPageNumber = () => { pageField.value = String(getView().getState().currentPage); };
  pageField.addEventListener("change", () => {
    const wanted = pageField.valueAsNumber;
    if (Number.isFinite(wanted)) getView().goToPage(wanted);
    showPageNumber();
  });
  // The number stays still while the person is in the field, and the pages may have scrolled meanwhile.
  pageField.addEventListener("blur", showPageNumber);

  const exactZoom = element("option", { value: "exact", hidden: true });
  const zoomSelect = element("select", { class: "zoom-select", "aria-label": text.zoom },
    ...namedZooms.map((zoom) => element("option", { value: zoom }, text.zooms[zoom])), exactZoom);
  let chosenZoom: Zoom = "automatic";
  const setZoom = (zoom: Zoom) => { chosenZoom = zoom; getView().setZoom(zoom); };
  zoomSelect.addEventListener("change", () => setZoom(zoomSelect.value as Zoom));
  const zoomOut = iconButton("minus", text.zoomOut, () => setZoom(stepZoom({ currentScale: getView().getState().zoom, direction: "out" })));
  const zoomIn = iconButton("plus", text.zoomIn, () => setZoom(stepZoom({ currentScale: getView().getState().zoom, direction: "in" })));

  const toolbar = element("div", { class: "reader-toolbar", role: "group", "aria-label": text.toolbar },
    element("div", { class: "tool-group" }, previous, pageField, element("span", { class: "page-count" }, text.pageCount(pageCount)), next),
    element("div", { class: "tool-group" }, zoomOut, zoomSelect, zoomIn),
  );
  if (onShare) {
    const share = element("button", { type: "button", class: "button-secondary reader-download" }, makeIcon({ ownerDocument, name: "share" }), text.share);
    share.addEventListener("click", onShare);
    toolbar.append(share);
  }
  const save = element("button", { type: "button", class: "button-primary reader-download" }, makeIcon({ ownerDocument, name: "download" }), text.save);
  save.addEventListener("click", onSave);
  toolbar.append(save);

  return {
    toolbar,
    show({ currentPage, zoom }: PageViewState) {
      if (ownerDocument.activeElement !== pageField) pageField.value = String(currentPage);
      previous.disabled = currentPage <= 1;
      next.disabled = currentPage >= pageCount;
      exactZoom.textContent = percent(zoom);
      zoomSelect.value = typeof chosenZoom === "number" ? "exact" : chosenZoom;
    },
  };
}
