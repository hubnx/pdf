import { validateExternalLinkUrl } from "../viewer/links.ts";

export type ExternalLinkDecision = "open" | "cancel";

interface ExternalLinkRequest {
  url: string;
  ask: (destination: { readonly href: string; readonly origin: string }) => Promise<ExternalLinkDecision>;
  openExternal: (href: string) => Promise<void>;
}

export async function requestExternalLink({
  url,
  ask,
  openExternal,
}: ExternalLinkRequest): Promise<"blocked" | "cancelled" | "opened"> {
  const href = validateExternalLinkUrl(url);
  if (href === null) return "blocked";

  const decision = await ask({ href, origin: new URL(href).origin });
  if (decision !== "open") return "cancelled";

  await openExternal(href);
  return "opened";
}
