/// <reference types="vite/client" />
import type { D1Migration } from "@cloudflare/vitest-plugin";
import type { WorkerEnv } from "../src/config/env";

declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      readonly TEST_MIGRATIONS: D1Migration[];
    }
  }
}
