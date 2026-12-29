import { expect, test } from "vitest";
import { answer, button, form, open, typedText, widget } from "./form-fixture.ts";

// The worker patch covers boxes known to the page. Unlisted boxes on undrawn pages,
// two checked boxes for one stored answer and repairs hiding the Adobe warning are deferred to January.

/** An object each time the file has it: a copy holds the PDF as it was and, after it, what changed. */
function written({ number, bytes }: { number: number; bytes: Uint8Array }): readonly string[] {
  return [...new TextDecoder("latin1").decode(bytes).matchAll(new RegExp(`\\n${number} 0 obj\\s(.*?)endobj`, "gs"))].map(([, object]) => object!);
}

/** As every program that reads a form's answers sees it, whatever the boxes look like. */
function valueOf({ field, bytes }: { field: number; bytes: Uint8Array }): string | undefined {
  return written({ number: field, bytes }).at(-1)?.match(/\/V\s*\/(\w+)/)?.[1];
}

test("Rule: a check mark moved to another box is the field's answer in the copy, not only the box's look, whichever box comes first", async () => {
  const [yes, no] = [answer + 1, answer + 2];
  const field = (value: string) => `<< /FT /Btn /T (answer) /V /${value} /Kids [7 0 R 8 0 R] >>`;
  const answeredNo = { 6: field("no"), 7: button({ field: answer, on: "yes" }), 8: button({ field: answer, on: "no", state: "no" }) };
  const unlisted = { 1: "<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] /DR << /Font << /Helv 13 0 R >> >> >> >>" };
  // Other programs have saved such forms with a box that looks checked. The person chose the other one, and this one again.
  const savedWrong = { 6: field("Off") };
  for (const [other, on, off, chosen] of [[{}, no, yes, "no"], [answeredNo, yes, no, "yes"], [unlisted, no, yes, "no"], [savedWrong, yes, no, "yes"]] as const) {
    const { document, give } = await open(form(other));
    give(`${off}R`, false);
    give(`${on}R`, true);
    const { bytes, missing } = await document.saveCopy();
    expect(missing).toEqual([]);
    expect(valueOf({ field: answer, bytes })).toBe(chosen);
    // Without XFA data the form itself stays as it was.
    expect(written({ number: 1, bytes })).toHaveLength(1);
    const copy = await (await open(bytes)).read();
    expect([copy.get(`${on}R`), copy.get(`${off}R`)]).toEqual([chosen, "Off"]);
  }
  // A box can also look empty in a field that has its answer.
  for (const other of [{}, { 7: button({ field: answer, on: "yes" }) }]) {
    const { document, give } = await open(form(other));
    give(`${yes}R`, false);
    expect(valueOf({ field: answer, bytes: (await document.saveCopy()).bytes })).toBe("Off");
  }
});

/** The objects of a form that has its answers a second time, as XFA data. */
function withXfa({
  fields = "5 0 R 6 0 R 9 0 R 12 0 R 14 0 R",
  data = "<order><size/></order>",
  datasets = `<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data xfa:dataNode="dataGroup">${data}</xfa:data></xfa:datasets>`,
  xfa = "[(xdp:xdp) 4 0 R (datasets) 15 0 R (</xdp:xdp>) 4 0 R]",
  more = "",
  catalog = "/Perms << /UR3 13 0 R >>",
  isApart = false,
}: {
  fields?: string;
  data?: string;
  datasets?: string;
  /** It comes in parts, the first and last of which only open and close it, or in one piece. */
  xfa?: string;
  more?: string;
  /** What the PDF's first object has besides the form: Adobe's usage rights, unless the test needs something else. */
  catalog?: string;
  isApart?: boolean;
} = {}) {
  const acroForm = `<< /XFA ${xfa} /Fields [${fields}] /DR << /Font << /Helv 13 0 R >> >> ${more} >>`;
  return {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm ${isApart ? "16 0 R" : acroForm} ${catalog} >>`,
    15: `<< /Length ${datasets.length} >>\nstream\n${datasets}\nendstream`,
    16: acroForm,
  };
}

test("Rule: a form that keeps its answers a second time, as XFA data, has them only once in a copy, and no seal on the form as it was", async () => {
  for (const xfa of [undefined, "15 0 R"]) for (const isApart of [true, false]) {
    // For the letters of the first one, pdf.js also asks other programs to draw the form's answers, in the same place.
    for (const [id, value] of [["5R", "Zoë"], [`${answer + 1}R`, false]] as const) {
      const { document, pdf, give } = await open(form({ ...withXfa({ isApart, ...xfa && { xfa } }), 12: widget("/FT /Ch /T (days) /Opt [(Mon) (Tue)]"), 14: widget("/FT /Tx /T (notes) /AP << /N 4 0 R >>") }));
      give(id, value);
      // Pictures come with words for people who can't see them, which pdf.js also writes into the PDF's first object.
      pdf.annotationStorage.setValue("pdfjs_internal_editor_0", { ...typedText("Signed"), accessibilityData: { type: "Figure", alt: "Signature" }, structTreeParentId: null });

      const { bytes, missing, hasOldAnswers } = await document.saveCopy();
      expect([missing, hasOldAnswers]).toEqual([[], false]);
      // The fields without an answer and the data are as they were.
      expect([12, 14, 15].map((number) => written({ number, bytes }).length)).toEqual([1, 1, 1]);
      const root = written({ number: 1, bytes }).at(-1)!;
      const acroForm = isApart ? written({ number: 16, bytes }).at(-1)! : root;
      expect(acroForm).toContain("/Fields");
      expect(acroForm).not.toContain("/XFA");
      expect(root).toContain("/StructTreeRoot");
      expect(root).not.toContain("/Perms");
      expect((await (await open(bytes)).read()).get(id)).toBe(value || "Off");
    }
  }
});

test.each(["untouched", "changed back"])("Rule: even with the name %s the copy leaves out the other name in XFA", async (kind) => {
  const { document, give } = await open(form(withXfa({ data: "<person>Grace</person>" })));
  if (kind === "changed back") {
    give("5R", "Ed");
    expect((await document.saveCopy()).leavesOutAnswers).toBe(true);
    give("5R", "Ada");
  }
  const { bytes, missing, leavesOutAnswers, hasOldAnswers } = await document.saveCopy();
  expect(written({ number: 1, bytes }).at(-1)).not.toContain("/XFA");
  expect((await (await open(bytes)).read()).get("5R")).toBe("Ada");
  expect([missing, leavesOutAnswers, hasOldAnswers]).toEqual([[], true, false]);
});

test("Rule: a certified form keeps its untouched XFA answers without writing them into the fields", async () => {
  const original = form({
    ...withXfa({ catalog: "/Perms << /DocMDP 13 0 R >>", data: "<person>Grace</person><days><value>Mon</value><value>Tue</value></days>", more: "/NeedAppearances true" }),
    5: widget("/FT /Tx /T (person[0])"),
    12: widget("/FT /Ch /Ff 2097152 /T (days) /Opt [(Mon) (Tue) (Wed)]"),
  });
  const { document, give, read } = await open(original);
  const shown = await read();
  expect([shown.get("5R"), shown.get("12R")]).toEqual(["Grace", ["Mon", "Tue"]]);
  expect((await document.saveCopy()).bytes).toEqual(original);
  give("12R", ["Mon", "Tue"]);
  give("14R", "Bergen");
  const { bytes, missing, hasOldAnswers } = await document.saveCopy();
  expect([5, 12, 15].map((number) => written({ number, bytes }).length)).toEqual([1, 1, 1]);
  expect([missing, hasOldAnswers]).toEqual([[], true]);
});

const claim = "/FT /Btn /T (claim)";
const radio = `${claim} /Ff 32768 /AS /Off /AP << /N << /Yes 4 0 R /Off 4 0 R >> >>`;

test.each([["checkbox", claim], ["radio button", `${radio} /Opt [()]`]] as const)("Rule: an empty XFA answer can turn a %s on", async (_, button) => {
  const { document, pdf, give } = await open(form({
    ...withXfa({ data: "<claim/>", more: "/NeedAppearances true" }), 14: widget(button),
  }));
  const field = (await (await pdf.getPage(1)).getAnnotations()).find(({ id }) => id === "14R");
  expect([field.fieldValue, field.checkBox ? field.exportValue : field.buttonValue]).toEqual(["", ""]);
  give("5R", "Ed");
  const { bytes, missing, hasOldAnswers } = await document.saveCopy();
  expect(written({ number: 1, bytes }).at(-1)).toContain("/XFA");
  expect((await (await open(bytes)).read()).get("14R")).toBe("");
  expect([missing, hasOldAnswers]).toEqual([[], true]);
});

test.each(["", "Unknown"])("Rule: an unchecked radio stays unchecked when XFA's '%s' gives way to Off", async (value) => {
  const { document, give, read } = await open(form({
    ...withXfa({ data: `<claim>${value}</claim>` }), 14: widget(`${radio} /DV /Off`),
  }));
  expect((await read()).get("14R")).toBe(value);
  give("5R", "Ed");
  const { bytes, missing, leavesOutAnswers } = await document.saveCopy();
  expect((await (await open(bytes)).read()).get("14R")).toBe("Off");
  expect(leavesOutAnswers).toBe(value !== "");
  expect(missing).toEqual([]);
});

type Form = Parameters<typeof withXfa>[0] & { other?: Record<number, string> };

/** Change only the name and check every answer on the page, including those nobody touched. */
async function changeName({ other, ...xfa }: Form) {
  const { document, give, read } = await open(form({ ...withXfa(xfa), ...other }));
  const expected = (await read()).set("5R", "Zoë");
  give("5R", "Zoë");
  const { bytes, missing, hasOldAnswers, leavesOutAnswers } = await document.saveCopy();
  expect(missing).toEqual([]);
  expect(await (await open(bytes)).read()).toEqual(expected);
  expect(written({ number: 15, bytes })).toHaveLength(1);
  const keepsXfa = written({ number: 1, bytes }).at(-1)!.includes("/XFA");
  expect(hasOldAnswers).toBe(keepsXfa);
  return { keepsXfa, leavesOutAnswers };
}

test.each([[true, [1, 2]], [false, [2, 1]]])("Rule: a copy without XFA data writes only what is new: the form where it's an object of its own (%s), or else the PDF's first object", async (isApart, times) => {
  const { document, give } = await open(form(withXfa({ isApart, catalog: "" })));
  give("5R", "Zoë");
  const { bytes } = await document.saveCopy();
  expect([1, 16].map((number) => written({ number, bytes }).length)).toEqual(times);
  expect(written({ number: isApart ? 16 : 1, bytes })[1]).not.toContain("/XFA");
});

const amount = widget("/FT /Tx /T (order.amount) /V (500.00)");
const template = '<template xmlns="http://www.xfa.org/schema/xfa-template/3.3/"><subform name="order"><field name="amount"><ui><numericEdit/></ui><bind match="dataRef" ref="$record.claim"/></field></subform></template>';
test.each<[string, Form, boolean]>([
  ["no text at all", { data: '<person/><answer></answer><city> </city><order number=" "/>' }, false],
  ["0 for boxes", { data: '<answer>0</answer><agreed>0</agreed><order claim="0"/>', other: { 14: widget("/FT /Btn /T (agreed) /AS /Off /AP << /N << /1 4 0 R >> >>") } }, false],
  ["0 where the page shows 500.00", { data: "<order><amount>0</amount></order>", other: { 12: amount } }, false],
  ["repeated zeros beside an empty checkbox", { data: "<amount>0</amount><claim/><amount>0</amount>", other: { 14: widget(`${claim} /AS /Off /AP << /N << /Yes 4 0 R >> >>`) } }, false],
  ["an unrecognized checkbox answer", { data: "<claim>Unknown</claim>", other: { 14: widget(`${claim} /AP << /N << /Yes 4 0 R >> >>`) } }, true],
  ["00 split across text and CDATA", { data: "<account>0<![CDATA[0]]></account>" }, true],
  ["00 split by a comment", { data: "<account>0<!-- split -->0</account>" }, true],
  ["0 bound to an amount under a checkbox's name", {
    data: "<order><claim>0</claim></order>",
    xfa: "[(xdp:xdp) 4 0 R (template) 17 0 R (datasets) 15 0 R (</xdp:xdp>) 4 0 R]",
    other: { 12: amount, 14: widget("/FT /Btn /T (order.eligibility.claim) /V /Off /AS /Off /AP << /N << /Yes 4 0 R /Off 4 0 R >> >>"), 17: `<< /Length ${template.length} >>\nstream\n${template}\nendstream` },
  }, false],
  ["a description beside the data", { datasets: '<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data/><dd:dataDescription xmlns:dd="http://ns.adobe.com/data-description/" dd:name="form"/></xfa:datasets>' }, false],
  ["the same text as the field", { data: "<person>Ada</person>" }, true],
  ["other text than the field", { data: "<person>Grace</person>" }, true],
  ["an attribute", { data: '<person title="Ada"/>' }, true],
  ["an application attribute", { data: '<person xmlns:hr="urn:hr" hr:number="12"/>' }, true],
  ["an answer in a group called dataDescription", { data: "<dataDescription><person>Grace</person></dataDescription>" }, true],
  ["an answer for a field on no page", { data: "<amount>5</amount>", fields: "5 0 R 17 0 R", other: { 17: widget("/FT /Tx /T (amount[0]) /DV (500.00)") } }, true],
  ["a field without a widget or children beside a listed widget", { fields: "5 0 R 17 0 R", other: { 17: "<< /FT /Tx /T (amount) /DV (500.00) >>" } }, false],
])("Rule: the copy leaves out XFA with %s and reports only answers beyond blanks and zeros", async (_, kind, leavesOutAnswers) => {
  expect(await changeName(kind)).toEqual({ keepsXfa: false, leavesOutAnswers });
});

type Case = [string, Form];
test.each<Case>([
  ["text that a field shows only from there", { data: "<amount>500.00</amount>", other: { 12: widget("/FT /Tx /T (amount[0])") } }],
  ["a blank that hides a default", { data: "<amount/>", other: { 12: widget("/FT /Tx /T (amount[0]) /DV (500.00)") } }],
  ["a mistake", { datasets: "<xfa:datasets><xfa:data><person" }],
  ["no end", { datasets: "<xfa:datasets><xfa:data><person/><note>0</note>" }],
  ["no end, in one piece", { datasets: "<xdp:xdp><xfa:datasets><xfa:data><note>0</note>", xfa: "15 0 R" }],
])("Rule: XFA data stays as it is when it has %s", async (_, kind) => {
  expect(await changeName(kind)).toEqual({ keepsXfa: true, leavesOutAnswers: false });
});

const pageWith = (...fields: number[]) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Annots [${fields.map((field) => `${field} 0 R`).join(" ")}] >>`;
const signature = "<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 10 20 10] /Contents <00> >>";
test.each<Case>([
  ["signed", { more: "/SigFlags 3", fields: "5 0 R 17 0 R", other: { 17: `<< /FT /Sig /V ${signature} >>` } }],
  ["signed in a field below another", { more: "/SigFlags 3", fields: "5 0 R 16 0 R", other: { 16: "<< /FT /Sig /Kids [17 0 R] >>", 17: `<< /Parent 16 0 R /V ${signature} >>` } }],
  ["signed in a field that only its page has", { other: { 3: pageWith(5, 12, 14, 17), 16: "<< /FT /Sig /T (signed) >>", 17: widget(`/Parent 16 0 R /V ${signature}`) } }],
  ["certified", { catalog: "/Perms << /DocMDP 13 0 R >>" }],
  ["without fields in the form", { fields: "" }],
  ["without a readable field in the index", { fields: "99 0 R" }],
  ["with only a name in the index", { fields: "17 0 R", other: { 17: "<< /FT /Tx /T (amount) >>" } }],
  ["with pages that need rendering", { fields: "5 0 R", catalog: "/NeedsRendering true" }],
  ["with only a document signature", { fields: "17 0 R", more: "/SigFlags 1", other: { 3: pageWith(17), 17: "<< /Type /Annot /Subtype /Widget /FT /Sig /T (signed) /Rect [0 0 0 0] >>" } }],
  ["with a field in the index and none on the page", { fields: "5 0 R", other: { 3: pageWith() } }],
  ["with only a signature on the page", { fields: "5 0 R 17 0 R", other: { 3: pageWith(17), 17: widget("/FT /Sig /T (signed)") } }],
])("Rule: XFA stays in a signed, certified or stand-in form (%s), with a warning only for new answers", async (_, kind) => {
  const { document, pdf, read } = await open(form({ ...withXfa(kind), ...kind.other }));
  const expected = await read();
  if (expected.has("5R")) {
    expect(await changeName({ ...kind, data: "<person>Ada</person>" })).toEqual({ keepsXfa: true, leavesOutAnswers: false });
  }
  pdf.annotationStorage.setValue("pdfjs_internal_editor_0", typedText("Signed"));
  const { bytes, missing, hasOldAnswers, leavesOutAnswers } = await document.saveCopy();
  expect([missing, hasOldAnswers, leavesOutAnswers]).toEqual([[], false, false]);
  expect([1, 15].map((number) => written({ number, bytes }).length)).toEqual([1, 1]);
  const saved = await (await open(bytes)).read();
  for (const [id, value] of expected) expect(saved.get(id)).toEqual(value);
});

test("Rule: a place for a signature that nobody has signed yet doesn't keep a form's XFA data", async () => {
  expect(await changeName({ more: "/SigFlags 3", fields: "5 0 R 17 0 R", other: { 3: pageWith(5, 17), 17: widget("/FT /Sig /T (signed)") } })).toEqual({ keepsXfa: false, leavesOutAnswers: false });
});
