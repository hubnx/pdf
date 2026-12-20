import { fileURLToPath } from "node:url";

// Every package's tests share these, so one place sets them.
export const vitestSettings = {
  // First, so a worker whose vitest died ends itself instead of holding the Mac (12-20: twelve such orphans held a
  // build Mac at full CPU for 38 minutes).
  setupFiles: [fileURLToPath(new URL("./orphan-watchdog.ts", import.meta.url))],
  // Tests run at background priority on a busy Mac, where vitest's 5 s default failed real tests (12-20). A test about
  // a deadline sets its own limit.
  testTimeout: 20_000,
  // A before or after step has its own limit, 10 s by default, which a busy Mac also misses (surehand e0b4d40, 12-20).
  hookTimeout: 20_000,
  // Vitest's default is a worker per core (31 here); at load 22–28 they starved: random timeouts, workers that never
  // started, 165–347 s runs. Six ran all 301 of design's tests in 32 s at the same load (design f1b5193, 12-20).
  maxWorkers: 6,
};
