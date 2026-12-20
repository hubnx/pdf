import { defineConfig } from "vitest/config";
import { vitestSettings } from "../test-support/vitest-settings.ts";

export default defineConfig({ test: vitestSettings });
