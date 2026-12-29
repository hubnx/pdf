/** The kind of phone whose app this page is in, null in a browser. */
export function phoneOf(document: Document): "ios" | "android" | null {
  const kind = document.documentElement.dataset.phone;
  return kind === "ios" || kind === "android" ? kind : null;
}

/** What the phone's shell does for the app. A browser has none of it. */
export interface PhoneShell {
  onOpened(heard: (file: Promise<File>) => void): Promise<void>;
}
