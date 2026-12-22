import { defineConfig } from "vite";

// Plan ports 4190-4199 are reserved for hubnx PDF.
export default defineConfig({ server: { port: 4190, strictPort: true } });
