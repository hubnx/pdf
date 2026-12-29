import { onTestFinished } from "vitest";
import { openPdfDocument, pdfjsDocumentOf } from "./pdf-loader.ts";

export const widget = (more: string) => `<< /Type /Annot /Subtype /Widget /Rect [10 10 190 30] /DA (/Helv 12 Tf 0 g) ${more} >>`;
export const button = ({ field, on, state = "Off" }: { field: number; on: string; state?: string }) =>
  widget(`/Parent ${field} 0 R /AS /${state} /AP << /N << /${on} 4 0 R /Off 4 0 R >> >>`);

/** A form saved earlier with every field answered, or with other objects by their number. A button's is one or two above its field's. */
export const answer = 6;
export const size = 9;
export function form(other: Record<number, string> = {}): Uint8Array<ArrayBuffer> {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R 6 0 R 9 0 R 12 0 R 14 0 R] /DR << /Font << /Helv 13 0 R >> >> >> >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [5 0 R 7 0 R 8 0 R 10 0 R 11 0 R 12 0 R 14 0 R] >>",
    "<< /Type /XObject /Subtype /Form /BBox [0 0 180 20] /Length 0 >>\nstream\n\nendstream",
    widget("/FT /Tx /T (person[0]) /TU (Full name) /V (Ada)"),
    "<< /FT /Btn /T (answer) /V /yes /Kids [7 0 R 8 0 R] >>",
    button({ field: answer, on: "yes", state: "yes" }),
    button({ field: answer, on: "no" }),
    "<< /FT /Btn /Ff 32768 /T (order.size[0]) /V /small /Kids [10 0 R 11 0 R] >>",
    button({ field: size, on: "small", state: "small" }),
    button({ field: size, on: "large" }),
    widget("/FT /Ch /Ff 2097152 /T (days) /V [(Mon) (Tue)] /Opt [(Mon) (Tue) (Wed)]"),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    widget("/FT /Ch /T (city) /V (Oslo) /I [0] /Opt [(Oslo) (Bergen)]"),
    "<< >>",
    "<< >>",
    "<< >>",
  ];
  let pdf = "%PDF-1.7\n";
  const rows = objects.map((object, index) => {
    const offset = String(pdf.length).padStart(10, "0");
    pdf += `${index + 1} 0 obj\n${other[index + 1] ?? object}\nendobj\n`;
    return `${offset} 00000 n \n`;
  });
  const start = pdf.length;
  const count = rows.length + 1;
  return new TextEncoder().encode(`${pdf}xref\n0 ${count}\n0000000000 65535 f \n${rows.join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}

export async function open(bytes: Uint8Array) {
  const document = await openPdfDocument({ bytes });
  onTestFinished(() => document.destroy());
  const pdf = pdfjsDocumentOf(document);
  const give = (id: string, value: unknown) => pdf.annotationStorage.setValue(id, { value });
  const read = async () => new Map((await (await pdf.getPage(1)).getAnnotations()).map((field) => [field.id as string, field.fieldValue as unknown]));
  return { document, pdf, give, read };
}

/** Text the person added to the first page, as pdf.js is given it to save. */
export const typedText = (value: string) => ({ annotationType: 3, color: [0, 0, 0], fontSize: 12, value, pageIndex: 0, rect: [10, 100, 90, 120], rotation: 0 });
