# Gate 0 item 7 — Flattening filled forms on save

**Verdict — `defer-to-r3-or-engine`.** R1 can save filled forms with pdf.js. Both fields remain editable. Defer flattening to R3 unless the engine separately proves a simple way to do it.

## Measured output

Measured on 2026-12-21 with Node.js v22.23.3 on Linux.

| Metric | Value |
|---|---|
| `pdfjs-dist` version | `6.5.438` |
| Original PDF | 1,269 bytes |
| Saved PDF | 1,966 bytes (+697) |
| Built-in flatten option | None |
| Interactive widgets after `saveDocument()` | 2 of 2 |
| Values read from the reopened PDF | `FullName` = `Ada Lovelace`, `Agreed` = `Yes` |

## Findings

- The only optional argument to `PDFDocumentProxy.saveDocument()` is `printToPDF`, a Firefox callback for rendering appearances. Neither the save API nor `annotationStorage` exposes a flattening option.
- After filling both fields through `annotationStorage` and saving, `getAnnotations()` still returned both widgets with appearances and `readOnly` set to `false`.
- The fixture loaded without warnings. During save, pdf.js warned that Node lacks `OffscreenCanvas`. This proof checks saved field state. It does not verify visual rendering.
