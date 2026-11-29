// DEV ONLY: runs `next dev` against the mock room server (scripts/mock-room-server.ts),
// so the host screen and phones work locally without the real Worker.
//
//   pnpm dev:mock               → pages on http://localhost:3000, mock rooms on :8787
//   pnpm dev:mock --speed 4     → every game timer four times faster
//
// Phones on the same network can join through the host machine's LAN address; set
// MOCK_HOST to that address so the pages connect to the mock there.

import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    speed: { type: "string", default: "1" },
    port: { type: "string", default: "3000" },
    "mock-port": { type: "string", default: "8787" },
  },
});

const app = join(import.meta.dirname, "..");
const mockHost = process.env["MOCK_HOST"] ?? "localhost";
const children: ChildProcess[] = [];

function run(cmd: string, args: string[], env: Record<string, string> = {}): void {
  const child = spawn(cmd, args, { cwd: app, stdio: "inherit", env: { ...process.env, ...env } });
  child.on("exit", (code) => {
    for (const c of children) if (c !== child) c.kill();
    process.exit(code ?? 0);
  });
  children.push(child);
}

run(process.execPath, [
  "--experimental-transform-types",
  "--disable-warning=ExperimentalWarning",
  "scripts/mock-room-server.ts",
  "--port",
  values["mock-port"],
  "--speed",
  values.speed,
]);
run(join(app, "node_modules", ".bin", "next"), ["dev", "--port", values.port], {
  NEXT_PUBLIC_ROOM_ORIGIN: `http://${mockHost}:${values["mock-port"]}`,
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    for (const c of children) c.kill(signal);
  });
}
