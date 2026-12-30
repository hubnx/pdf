import { onOpened, phone, save, share } from "@hubnx/phone";
import type { SaveFile, ShareFile } from "./local-download/hand-over.ts";
import type { PhoneShell } from "./phone.ts";

export const phoneOptions = {
  phone: { onOpened },
  async save(file) {
    if (!await save(file)) return "dismissed";
    return phone === "android" ? "in-downloads" : "saved";
  },
  async share(file) {
    await share({ files: [file] });
    return "unknown";
  },
} satisfies { phone: PhoneShell; save: SaveFile; share: ShareFile };
