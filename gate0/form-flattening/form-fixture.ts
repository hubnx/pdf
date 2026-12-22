function checkboxAppearance(drawing: string): string {
  return `<< /Type /XObject /Subtype /Form /BBox [0 0 16 16] /Resources << >> /Length ${drawing.length} >>
stream
${drawing}
endstream`;
}

export function createTwoFieldFormPdf(): Uint8Array {
  const box = "1 1 14 14 re S";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /AcroForm 6 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Annots [4 0 R 5 0 R] >>",
    "<< /Type /Annot /Subtype /Widget /FT /Tx /T (FullName) /V () /Rect [72 680 300 710] /F 4 /P 3 0 R >>",
    "<< /Type /Annot /Subtype /Widget /FT /Btn /T (Agreed) /V /Off /AS /Off /Rect [72 640 88 656] " +
      "/F 4 /P 3 0 R /AP << /N << /Off 8 0 R /Yes 9 0 R >> >> >>",
    "<< /Fields [4 0 R 5 0 R] /DA (/Helv 12 Tf 0 g) /DR << /Font << /Helv 7 0 R >> >> >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    checkboxAppearance(box),
    checkboxAppearance(`${box} 2 w 3 8 m 7 4 l 13 12 l S`),
  ];

  // All fixture text is ASCII, so string lengths are byte offsets.
  let pdf = "%PDF-1.7\n";
  const size = objects.length + 1;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (const [index, body] of objects.entries()) {
    xref += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  }
  const trailer = `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  return new TextEncoder().encode(pdf + xref + trailer);
}
