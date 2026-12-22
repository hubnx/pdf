import { getDocument, version as pdfjsVersion, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createTwoFieldFormPdf } from "./form-fixture.ts";

export interface FormFlatteningMeasurement {
  pdfjsVersion: string;
  originalByteLength: number;
  savedByteLength: number;
  hasBuiltInFlattenOption: boolean;
  widgetAnnotationsRemainingAfterSave: number;
  filledValuesReadableAfterSave: boolean;
  verdict: "possible-simply-in-pdfjs" | "defer-to-r3-or-engine";
}

const fullName = "Ada Lovelace";

interface Widget {
  id: string;
  fieldName: string;
  fieldValue: string;
  exportValue?: string;
}

export async function withForm<T>(
  data: Uint8Array,
  inspect: (document: PDFDocumentProxy, widgets: Widget[]) => T | Promise<T>,
): Promise<T> {
  const options = { data, isEvalSupported: false, useSystemFonts: true };
  const task = getDocument(options);
  try {
    const document = await task.promise;
    const page = await document.getPage(1);
    const annotations = await page.getAnnotations();
    return await inspect(document, annotations.filter(item => item.subtype === "Widget"));
  } finally {
    await task.destroy();
  }
}

function hasFlattenOption(document: PDFDocumentProxy): boolean {
  // The only save argument is a Firefox appearance callback (checked against the public types in the test).
  // Also check for a named flattening method or flag without invoking getters.
  return [document, document.saveDocument, document.annotationStorage].some(api => {
    const members = [...Object.getOwnPropertyNames(api), ...Object.getOwnPropertyNames(Object.getPrototypeOf(api))];
    return members.some(name => /flatten/i.test(name));
  });
}

// docs/plan.md, R1 › Fill: "flatten when saving, if pdf.js or the engine does it simply (Gate 0), else R3."
// docs/parts.md, Gate 0 item 7: "pdf.js flattening of filled forms on save: possible simply or not (R1's *flatten*, else R3)."
export async function runFormFlatteningProof(): Promise<FormFlatteningMeasurement> {
  const original = createTwoFieldFormPdf();
  // Opening a PDF can transfer its buffer to the worker. Measure each size before opening.
  const originalByteLength = original.byteLength;
  const { saved, checkedValue, hasBuiltInFlattenOption } = await withForm(original, async (document, widgets) => {
    const name = widgets.find(field => field.fieldName === "FullName");
    const agreed = widgets.find(field => field.fieldName === "Agreed");
    if (!name || !agreed?.exportValue) throw new Error("FormFixtureMissingField: expected FullName and Agreed");

    document.annotationStorage.setValue(name.id, { value: fullName });
    document.annotationStorage.setValue(agreed.id, { value: true });
    return {
      hasBuiltInFlattenOption: hasFlattenOption(document),
      checkedValue: agreed.exportValue,
      saved: await document.saveDocument(),
    };
  });

  const savedByteLength = saved.byteLength;
  return withForm(saved, (_, widgets) => {
    const filledValuesReadableAfterSave =
      widgets.some(field => field.fieldName === "FullName" && field.fieldValue === fullName) &&
      widgets.some(field => field.fieldName === "Agreed" && field.fieldValue === checkedValue);

    return {
      pdfjsVersion,
      originalByteLength,
      savedByteLength,
      hasBuiltInFlattenOption,
      widgetAnnotationsRemainingAfterSave: widgets.length,
      filledValuesReadableAfterSave,
      verdict: hasBuiltInFlattenOption && widgets.length === 0 ? "possible-simply-in-pdfjs" : "defer-to-r3-or-engine",
    };
  });
}
