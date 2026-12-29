// @vitest-environment happy-dom
import "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { expect, test, vi } from "vitest";
import { showPages } from "./page-view.ts";

// pdf.js's viewer needs a real layout to draw pages, so the browser check covers that.
vi.mock("../document/pdf-loader.ts", () => ({ pdfjsDocumentOf: () => ({ annotationStorage: {}, getFieldObjects: async () => null }) }));

test("Rule: an answer is a change to the PDF, and so is what a form's own Reset button does", () => {
  vi.spyOn(PDFViewer.prototype, "setDocument").mockImplementation(() => {});
  const container = document.createElement("div");
  document.body.append(container);
  const onEdited = vi.fn();
  const view = showPages({ container, document: { pageCount: 1 } as never, label: "Pages", onChange: () => {}, onMarksChange: () => {}, onEdited, onExternalLink: () => {} });
  const field = document.createElement("input");
  container.querySelector(".pdfViewer")!.append(field);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  expect(onEdited).toHaveBeenCalledTimes(1);
  // As pdf.js sends it: to the field alone.
  field.dispatchEvent(new Event("resetform"));
  expect(onEdited).toHaveBeenCalledTimes(2);
  view.destroy();
});
