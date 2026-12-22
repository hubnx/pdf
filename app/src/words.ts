import { productName } from "./product.ts";

// Plan (decision 13, How it's built): "English first; the words in one file ready for translation" — "words.ts holds every word shown".
export const words = Object.freeze({
  appTitle: productName,
  skipToContent: "Skip to content",
  cancel: "Cancel",
  start: Object.freeze({
    openButton: "Open a PDF",
    dropPrompt: "Drop a PDF here or open a file — nothing leaves your computer",
    notPdfError: "Only PDF files can be opened here.",
    recentHeading: "Recent files",
    recentEmpty: "No recent files yet",
    recentStorageError: "Recent files could not be read from browser storage.",
    removeRecent: "Remove",
    chooseAgain: (fileName: string) => `Choose ${fileName} again to open it. hubnx PDF keeps no copy of your files.`,
  }),
  theme: Object.freeze({ label: "Theme", light: "Light", dark: "Dark", system: "System" }),
  reader: Object.freeze({
    opening: "Opening…",
    pages: "Pages",
    openFailed: "This PDF couldn't be opened.",
    toolbar: "Page, zoom and download",
    previousPage: "Previous page",
    nextPage: "Next page",
    pageField: "Page number",
    pageCount: (count: number) => `of ${count}`,
    zoom: "Zoom",
    zoomOut: "Zoom out",
    zoomIn: "Zoom in",
    zooms: Object.freeze({ automatic: "Automatic zoom", "fit-width": "Fit width", "fit-page": "Fit page" }),
    download: "Download PDF",
    copyName: (name: string) => `${name} (filled)`,
    downloadFailed: "The filled PDF couldn't be made. Your entries are still here; try again.",
    damagedPage: (page: number) => `Page ${page} of this PDF is damaged. You can read the other pages, but a filled copy can't be made.`,
    cannotSaveField: "This PDF can't save an answer in this field.",
    password: Object.freeze({
      title: "This PDF needs a password",
      prompt: (fileName: string) => `Enter the password for ${fileName}.`,
      label: "Password",
      show: "Show the password",
      open: "Open",
    }),
    link: Object.freeze({
      title: (site: string) => `Open a page on ${site}?`,
      emailTitle: (address: string) => `Write an email to ${address}?`,
      open: "Open link",
    }),
  }),
  document: Object.freeze({ backToStart: "Start", viewportLabel: "Document", sidePanelLabel: "Tools" }),
  tabs: Object.freeze({
    fillAndSign: "Fill & sign",
    signatures: "Signatures",
    askOthers: "Ask others",
    askOthersNotice:
      "Ask others to sign arrives in Release 2. Everything in Release 1 stays on your computer.",
  }),
} as const);
