import type { PhoneApp } from "@hubnx/phone/settings";
import { productName } from "./src/product.ts";

const app: PhoneApp = {
  slug: "pdf",
  name: productName,
  version: "1.0.0",
  web: { command: "pnpm build:phone", folder: "dist/phone" },
  icon: "phone/icon.png",
  background: { light: "#ffffff", dark: "#0a0a0a" },
  // Page and field dimensions use CSS round().
  oldest: { ios: "18.0", android: 26, webView: 125 },
  turns: true,
  opens: ["pdf"],
  reasons: {},
};

export default app;
