import { defineConfig } from "vite";
import { pdfjsFiles } from "./src/document/pdfjs-files.ts";

// Plan ports 4190-4199 are reserved for hubnx PDF.
export default defineConfig({ plugins: [pdfjsFiles()], server: { port: 4190, strictPort: true } });
