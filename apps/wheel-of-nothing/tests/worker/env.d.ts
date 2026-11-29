// Types for `cloudflare:workers` in tests: the Worker's bindings and its exports.
import type { Env as WorkerEnv } from "../../src/worker/env.ts";
import type * as WorkerModule from "../../src/worker/index.ts";

declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {}
    interface GlobalProps {
      mainModule: typeof WorkerModule;
      durableNamespaces: "Room";
    }
  }
}
