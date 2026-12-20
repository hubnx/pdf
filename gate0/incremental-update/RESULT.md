# Gate 0 Item 3: pdf.js incremental update proof

Proves the TypeScript half of plan decision 3: `pdf.js` saves form fills and added marks as an incremental update without altering any byte of an earlier certificate-signed revision.

## Measured output

Run date: 2026-12-20 on Node.js v22.23.3.

| Metric | Value |
|---|---|
| `pdfjs-dist` version | `6.5.438` |
| Original signed PDF size | `9319` bytes |
| Saved PDF size after form fill + mark | `10634` bytes (+`1315` bytes appended) |
| Signed prefix byte-for-byte preserved (`prefixPreserved`) | `true` |
| Second `%%EOF` present after original `%%EOF` (`secondEofPresent`) | `true` |
| Form field value persisted (`formFieldSaved`) | `true` (`ApplicantName` = `Ada Lovelace`) |
| Added FreeText mark persisted (`markSaved`) | `true` (`Reviewed Gate 0` via `pdfjs_internal_editor_0`) |
| Detached CMS signature valid before save (`signatureValidBefore`) | `true` |
| Detached CMS signature valid after save (`signatureValidAfter`) | `true` |
| Signed-range SHA-256 before save (`digestHexBefore`) | `9c2759ae2c189657f5bccb1815eec575206c63a3eb8f5c4ddaa10670114f433e` |
| Signed-range SHA-256 after save (`digestHexAfter`) | `9c2759ae2c189657f5bccb1815eec575206c63a3eb8f5c4ddaa10670114f433e` |

## Findings

- Both form field fills and newly added `FreeText` annotations (stored under `pdfjs_internal_editor_*` in `annotationStorage`) are written by `document.saveDocument()` as a standard PDF incremental update (updated page `/Annots`, updated widget `/V` + `/AP`, new `/FreeText` object + `/AP`, incremental `xref`, `/Prev` trailer, and a second `%%EOF`).
- Every byte of the original 9,319-byte signed revision stays identical, so the `/ByteRange` SHA-256 digest and detached CMS signature verify before and after saving.

## Remaining check (Mac)

- Python and pyHanko are not available in this container. Cross-verifying the saved incrementally updated PDF with pyHanko (including pyHanko's difference/modification check on the appended form fill and FreeText annotation) remains to be run on the Mac before marking Gate 0 item 3 fully closed.
