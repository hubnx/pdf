import { productName } from "../product.ts";

export type SiteRoutePath =
  | "/"
  | "/download/"
  | "/about/"
  | "/feedback/"
  | "/privacy/"
  | "/terms/"
  | "/e-signature-law/";

export interface SitePageSpec {
  path: SiteRoutePath;
  title: string;
  metaDescription: string;
  heading: string;
  lead: string;
  sections: readonly {
    heading: string;
    paragraphs: readonly string[];
    items?: readonly string[];
  }[];
  primaryLinks?: readonly { label: string; href: string }[];
}

export const SUITE_LINE =
  "Hub Nexus is building the next-generation productivity suite, free, with AI built in, made to compete with Microsoft, Google and Adobe.";

export const sitePages: readonly SitePageSpec[] = [
  {
    path: "/",
    title: `${productName} — Free, open-source PDF filler and signer`,
    metaDescription: `${productName} is a free, open-source way to fill, sign and check PDFs on your own computer instead of Acrobat or DocuSign.`,
    heading: productName,
    lead: `${productName} is a free, open-source (AGPL-3.0) way to fill, sign and check PDFs on your own computer instead of Acrobat or DocuSign.`,
    primaryLinks: [
      { label: "Open a PDF", href: "/app/" },
      { label: "Download", href: "/download/" },
    ],
    sections: [
      {
        heading: "Private by default",
        paragraphs: [
          "Open a PDF in the web app at /app/ with no account and nothing uploaded: every file stays on your computer.",
          "Install the desktop app for certificate files, smart cards, national ID cards and full offline signature checks.",
        ],
      },
    ],
  },
  {
    path: "/download/",
    title: `Download — ${productName}`,
    metaDescription: `Download ${productName} for Mac, Windows and Linux, from app stores or Homebrew, or open the web app in any browser.`,
    heading: `Download ${productName}`,
    lead: "Install the desktop app for certificate and smart-card signing, or run the web app in any browser at /app/.",
    primaryLinks: [{ label: "Open the web app", href: "/app/" }],
    sections: [
      {
        heading: "Desktop and browser",
        paragraphs: ["Choose the package that fits your system, or use /app/ in any browser with nothing to install."],
        items: [
          "Mac (Apple silicon and Intel)",
          "Windows",
          "Linux",
          "App stores (Mac App Store, Microsoft Store and Linux packages)",
          "Homebrew (brew install --cask hubnx-pdf)",
        ],
      },
    ],
  },
  {
    path: "/about/",
    title: `About — ${productName}`,
    metaDescription: `About ${productName}, Hub Nexus, our AGPL-3.0 source repository and third-party open-source licences.`,
    heading: `About ${productName}`,
    lead: SUITE_LINE,
    primaryLinks: [{ label: "Source repository (AGPL-3.0)", href: "https://github.com/hubnx/pdf" }],
    sections: [
      {
        heading: "Open source and third-party licences",
        paragraphs: [`${productName} is licensed under AGPL-3.0 and builds on open-source software:`],
        items: [
          "pdf.js — Apache-2.0 (viewing, text layer, form filling and added marks)",
          "pyHanko — MIT (PAdES certificate signing, timestamps and verification)",
          "python-pkcs11 — MIT (smart cards, USB tokens and national eID cards)",
          "python-build-standalone — MPL-2.0 (bundled offline Python runtime)",
        ],
      },
    ],
  },
  {
    path: "/feedback/",
    title: `Feedback — ${productName}`,
    metaDescription: `Report a bug or suggest an improvement for ${productName} without uploading private PDFs.`,
    heading: "Send feedback",
    lead: `Report a bug or tell us what felt unclear in ${productName}.`,
    sections: [
      {
        heading: "Before reporting a bug",
        paragraphs: [
          "Never attach or upload private, confidential or signed personal PDFs.",
          "Include your operating system, app version, steps to reproduce and, if needed, a small sample file with personal details removed.",
        ],
      },
    ],
  },
  {
    path: "/privacy/",
    title: `Privacy — ${productName}`,
    metaDescription: `${productName} Release 1 runs entirely on your own computer with no account, no document uploads and no tracking.`,
    heading: "Privacy",
    lead: "Release 1 runs entirely on your own computer: no account, no document uploads and no tracking.",
    sections: [
      {
        heading: "The only optional network requests",
        paragraphs: ["Your files stay on your device. The app only uses the network for four optional features:"],
        items: [
          "Timestamp servers when requesting a cryptographic timestamp.",
          "Certificate revocation checks (OCSP and CRL) when signing or checking a certificate.",
          "Trust lists (Adobe AATL and EU trusted lists) to refresh offline roots.",
          "App updates on desktop when checking for a newer release.",
        ],
      },
    ],
  },
  {
    path: "/terms/",
    title: `Terms — ${productName}`,
    metaDescription: `Plain-English open-source terms for ${productName}, licensed under AGPL-3.0 with no warranty.`,
    heading: "Terms",
    lead: `${productName} is free, open-source software licensed under AGPL-3.0.`,
    sections: [
      {
        heading: "Licence and no warranty",
        paragraphs: [
          "Your rights to use, study, modify and share this software are governed by the GNU Affero General Public License v3.0 (AGPL-3.0).",
          "The software is provided as is, with no warranty of any kind. Review every document before signing and confirm legal requirements for your jurisdiction.",
        ],
      },
    ],
  },
  {
    path: "/e-signature-law/",
    title: `E-signature law — ${productName}`,
    metaDescription: "Where electronic signatures do not apply under US ESIGN and how eIDAS signature levels work.",
    heading: "E-signature law",
    lead: "Electronic signatures are widely recognised, but statutory rules differ by country and document type.",
    sections: [
      {
        heading: "Where US ESIGN does not apply",
        paragraphs: ["Under the US ESIGN Act, electronic signatures do not apply to statutory exceptions including:"],
        items: [
          "Wills, codicils and testamentary trusts.",
          "Family law matters such as adoption, divorce and custody.",
          "Court papers, orders, notices and official court filings.",
          "Other statutory exceptions such as utility shutoff, eviction, foreclosure and insurance cancellation notices.",
        ],
      },
      {
        heading: "European Union eIDAS levels",
        paragraphs: ["The EU eIDAS regulation defines three electronic signature levels:"],
        items: [
          "SES (Simple Electronic Signature): basic electronic marks such as a drawn or typed signature.",
          "AdES (Advanced Electronic Signature): uniquely linked to the signer and able to detect later changes.",
          "QES (Qualified Electronic Signature): an AdES made with a qualified device and certificate, equivalent to a handwritten signature in the EU.",
        ],
      },
    ],
  },
];
