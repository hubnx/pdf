import { fileURLToPath } from "node:url";

// Every package's tests share these, so one place sets them.
export const vitestSettings = {
  // First, so a worker whose vitest died ends itself instead of holding the Mac (12-20: twelve such orphans held a
  // build Mac at full CPU for 38 minutes).
  setupFiles: [fileURLToPath(new URL("./orphan-watchdog.ts", import.meta.url))],
  // Tests run at background priority on a busy Mac, where vitest's 5 s default failed real tests (12-20). A test about
  // a deadline sets its own limit.
  testTimeout: 20_000,
};
