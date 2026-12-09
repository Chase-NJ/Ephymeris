import { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Launch } from "./launch.js";
import { Sidecar } from "./sidecar.js";

const HANDSHAKE = "EPHYMERIS_WS_PORT=4321 EPHYMERIS_WS_TOKEN=t";

/**
 * A stand-in sidecar: a Node script, spawned as the shell spawns the real one.
 * The `--` keeps the `--data-dir` that `start` appends away from Node itself.
 */
function script(source: string): Launch {
  return { program: process.execPath, args: ["-e", source, "--"], cwd: tmpdir() };
}

/** Exits when stdin closes, leaving `marker` behind to show it did. */
function exitsOnEof(marker: string): Launch {
  return script(`
    process.stdin.on("end", () => {
      require("node:fs").writeFileSync(${JSON.stringify(marker)}, "clean");
      process.exit(0);
    });
    process.stdin.resume();
    console.log(${JSON.stringify(HANDSHAKE)});
  `);
}

/** Ignores stdin closing and SIGTERM: only a hard kill ends it. */
const STUCK = script(`
  process.on("SIGTERM", () => {});
  process.stdin.resume();
  setInterval(() => {}, 1000);
  console.log(${JSON.stringify(HANDSHAKE)});
`);

/** Started, and past its handshake. */
async function started(launch: Launch, dir: string): Promise<Sidecar> {
  let ready!: () => void;
  const up = new Promise<void>((resolve) => (ready = resolve));
  const sidecar = new Sidecar({ ready: () => ready(), down: () => {} });
  live.push(sidecar);
  sidecar.start(launch, dir, {});
  await up;
  return sidecar;
}

const live: Sidecar[] = [];

/** The spawned process, which `Sidecar` keeps private. */
function childOf(sidecar: Sidecar): ChildProcess | null {
  return (sidecar as unknown as { child: ChildProcess | null }).child;
}
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ephymeris-sidecar-test-"));
  for (const level of ["info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

afterEach(() => {
  for (const sidecar of live.splice(0)) {
    const child = childOf(sidecar);
    sidecar.shutdown();
    // A fixture that ignores EOF and SIGTERM must not outlive a failed test.
    if (child && child.exitCode === null && child.signalCode === null) {
      try {
        process.kill(child.pid!, "SIGKILL");
      } catch {
        // already gone
      }
    }
  }
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("Sidecar.stop", () => {
  it("lets the sidecar shut itself down when stdin closes", async () => {
    const marker = join(dir, "clean");
    const sidecar = await started(exitsOnEof(marker), dir);
    expect(sidecar.running).toBe(true);

    await sidecar.stop(10_000);

    expect(existsSync(marker)).toBe(true);
    expect(sidecar.running).toBe(false);
  });

  it("kills a sidecar that is still running after the grace, even one that ignores SIGTERM", async () => {
    const sidecar = await started(STUCK, dir);

    await sidecar.stop(200);

    expect(sidecar.running).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("killing it"));
  });

  it("stops waiting for a child that does not exit even after SIGKILL", async () => {
    const sidecar = await started(STUCK, dir);
    const child = childOf(sidecar)!;
    const kill = vi.spyOn(ChildProcess.prototype, "kill").mockReturnValue(true);

    try {
      await sidecar.stop(200, 300);

      expect(kill).toHaveBeenCalledWith("SIGKILL");
      expect(sidecar.running).toBe(false);
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("giving up"));
    } finally {
      kill.mockRestore();
      process.kill(child.pid!, "SIGKILL");
    }
  });

  it("gives a second caller the shutdown already under way", async () => {
    const sidecar = await started(exitsOnEof(join(dir, "clean")), dir);

    const first = sidecar.stop(10_000);
    expect(sidecar.stop(10_000)).toBe(first);
    await first;

    expect(sidecar.running).toBe(false);
  });

  it("has nothing to do when no sidecar was started", async () => {
    const sidecar = new Sidecar({ ready: () => {}, down: () => {} });

    await sidecar.stop(10_000);

    expect(sidecar.running).toBe(false);
  });
});
