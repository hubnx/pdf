import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { beforeAll, describe, expect, expectTypeOf, it, vi } from "vitest";
import { createTwoFieldFormPdf } from "./form-fixture.ts";
import { runFormFlatteningProof, withForm, type FormFlatteningMeasurement } from "./proof.ts";

it("Rule: two-field fixture loads cleanly in pdf.js", async () => {
  const warnings = vi.spyOn(console, "warn");
  try {
    await withForm(createTwoFieldFormPdf(), (document, widgets) => {
      expect(document.numPages).toBe(1);
      expect(widgets).toMatchObject([
        { fieldName: "FullName", fieldType: "Tx", fieldValue: "", readOnly: false },
        { fieldName: "Agreed", fieldType: "Btn", checkBox: true, fieldValue: "Off", readOnly: false },
      ]);
    });
    expect(warnings).not.toHaveBeenCalled();
  } finally {
    warnings.mockRestore();
  }
});

describe("Gate 0 form flattening proof", () => {
  let result: FormFlatteningMeasurement;

  beforeAll(async () => {
    result = await runFormFlatteningProof();
  });

  it("Rule: filled values persist on save", () => {
    expect(result.filledValuesReadableAfterSave).toBe(true);
    expect(result.savedByteLength).toBeGreaterThan(result.originalByteLength);
  });

  it("Rule: saveDocument accepts only an appearance callback and keeps both widgets", () => {
    type AppearanceRenderer = (entries: object[]) => Promise<Uint8Array | null>;
    expectTypeOf<PDFDocumentProxy["saveDocument"]>().parameters.toEqualTypeOf<[printToPDF?: AppearanceRenderer | undefined]>();
    expect(result.hasBuiltInFlattenOption).toBe(false);
    expect(result.widgetAnnotationsRemainingAfterSave).toBe(2);
  });

  it("Rule: verdict matches measured widget state", () => {
    const flattened = result.hasBuiltInFlattenOption && result.widgetAnnotationsRemainingAfterSave === 0;
    expect(result.verdict).toBe(flattened ? "possible-simply-in-pdfjs" : "defer-to-r3-or-engine");
  });
});
