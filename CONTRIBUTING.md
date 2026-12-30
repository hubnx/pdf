# Contributing to hubnx PDF

Thanks for helping. hubnx PDF is a free, open-source app to fill in and sign PDFs in the browser (AGPL-3.0).

## Before your pull request is merged

Before your first pull request is merged, sign the CLA by commenting on it. Signing for a company? Write to pdf@hubnx.com for the Corporate CLA.

For anything larger than a fix, open an issue first, so you don't build what we can't take. **Never attach a PDF with real details in it**, yours or anybody's: a test makes its own.

## Where things are

| Folder | What is in it |
|---|---|
| `app/src/viewer/` | The pages on the screen: zoom, form fields, links and marks, on top of pdf.js |
| `app/src/reader/`, `app/src/shell/` | The window around them: its bar, its questions, opening a file |
| `app/src/document/` | Opening a PDF with pdf.js, and comparing a saved copy with what the pages show |
| `app/src/fill-sign/`, `app/src/signature/`, `app/src/placement/` | Putting text, dates, shapes and a signature on a page; drawing or typing that signature |
| `app/src/local-download/` | Saving or sharing the copy |
| `app/src/site/` | The website around the app |
| `app/phone/`, `app/src/phone.ts` | The same app for phones and tablets |
| `gate0/` | Proofs from before the app was built: a change added to a signed file leaves its signature whole |
| `patches/` | Our change to pdf.js, applied at each install: a saved copy holds a form's answers once, the ones its pages show |
| `server/` | Settings for a later release. The app needs no server |

## Run and check

With Node 24 and [pnpm](https://pnpm.io):

| What | Command |
|---|---|
| Install | `pnpm install --frozen-lockfile` |
| Run it | `pnpm --filter @hubnx-pdf/app dev`, then open http://localhost:4190 |
| Check it | `pnpm typecheck`, `pnpm test` |
| Build it | `pnpm --filter @hubnx-pdf/app build`, `pnpm --filter @hubnx-pdf/app build:site` |

A few rules: no PDF, answer or signature leaves the device, every control works from the keyboard and has a name a screen reader reads, a failure is said in plain words and never hidden, and whatever could go wrong silently has a test.
