# hubnx PDF

**Fill in and sign PDFs without uploading them. It's free, it runs in your browser, and your file stays on your device.**

<a href="https://pdf.hubnx.com/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/signed-dark.webp">
    <img src="docs/pictures/signed-light.webp" alt="hubnx PDF with a school's permission form, filled in and signed. Beside it, the signature and the tools: text, date, check mark and more." width="760">
  </picture>
</a>

Open [pdf.hubnx.com](https://pdf.hubnx.com/), choose the form someone sent you, fill it in, sign it and save it. There's nothing to install, no account and no watermark.

[Open a PDF](https://pdf.hubnx.com/app/) · [Privacy](https://pdf.hubnx.com/privacy/) · [Licenses](https://pdf.hubnx.com/app/licenses/)

If hubnx PDF is useful to you, a star on GitHub helps other people find it.

## What it does

- **Fills in a form**: its boxes, lists and check marks, or anywhere on a page that has none.
- **Adds** text, dates, check marks, crosses, dots, circles, boxes and lines.
- **Signs**: draw your signature and initials, or type your name and pick a handwriting. Keep them on your device for next time if you like.
- **Opens a PDF that has a password**, if you know it.
- **Checks its own work**: it opens the copy it saved again and tells you if an answer is missing from it.

It can't sign with a certificate (a digital ID), send a PDF around for others to sign, change the text already in a PDF, or work out the totals of a form that adds itself up.

## What's missing for you?

We want hubnx PDF to be the best way to fill in and sign a PDF. What do you still open another app for? [Open an issue](https://github.com/hubnx/pdf/issues) or write to [pdf@hubnx.com](mailto:pdf@hubnx.com). Please don't send us a PDF with your own details in it.

## For developers

- **[pdf.js](https://mozilla.github.io/pdf.js/), Mozilla's PDF reader, shows the pages.** The rest is TypeScript without a framework, one folder for each job in [app/src/](app/src/).
- **A saved copy is your file with your changes added at its end.** Nothing that was in it is rewritten.
- **Nothing is uploaded.** The site's content policy, which your browser shows among the page's response headers, lets the app connect only to its own server, for fonts and letter tables.

## Build it yourself

You need Node 24 and [pnpm](https://pnpm.io).

```sh
pnpm install --frozen-lockfile
pnpm --filter @hubnx-pdf/app dev
```

Then open http://localhost:4190. `pnpm typecheck` and `pnpm test` are the checks. [CONTRIBUTING.md](CONTRIBUTING.md) says how the code is laid out.

## License

[AGPL-3.0](LICENSE). The libraries and fonts keep their own licenses, all listed at [pdf.hubnx.com/app/licenses](https://pdf.hubnx.com/app/licenses/).

Made by [Hub Nexus](https://hubnx.com).
