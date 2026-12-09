/**
 * Spawns and supervises the Python sidecar (`ARCHITECTURE.md#process-lifecycle`).
 *
 * The sidecar binds an ephemeral loopback port and prints one handshake line
 * on stdout (`handshake.ts`). The endpoint is held here for a window that asks
 * late and announced to every window as it arrives. The child's stdin is held
 * open for the life of the app: its EOF is how the sidecar learns the shell is
 * gone, even when this process is killed outright. Never respawned.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

import type { SidecarEndpoint } from "./bridge.js";
import { parseHandshake } from "./handshake.js";
import type { Launch } from "./launch.js";

/**
 * How long `stop` lets the sidecar shut itself down: long enough for its own
 * shutdown, which waits up to ~8 s for the `arduino-cli` daemon before killing it.
 */
export const SIDECAR_STOP_GRACE_MS = 12_000;

export interface SidecarEvents {
  ready(endpoint: SidecarEndpoint): void;
  /** The sidecar exited or never started. Sent once. */
  down(): void;
}

export class Sidecar {
  private child: ChildProcess | null = null;
  private current: SidecarEndpoint | null = null;
  private downSent = false;
  private stopping: Promise<void> | null = null;

  constructor(private readonly events: SidecarEvents) {}

  /** Null until the handshake, and again once the sidecar has exited. */
  get endpoint(): SidecarEndpoint | null {
    return this.current;
  }

  start(launch: Launch, dataDir: string, env: Record<string, string>): void {
    const args = [...launch.args, "--data-dir", dataDir];
    console.info(`spawning sidecar: ${launch.program} ${args.join(" ")}`);

    const child = spawn(launch.program, args, {
      cwd: launch.cwd,
      env: {
        ...process.env,
        // Python picks its text encoding from the locale at interpreter
        // startup, which on the lab PCs is cp1252: a task spec with an em
        // dash or a µ would decode to mojibake. Only the environment is early
        // enough to fix that.
        PYTHONUTF8: "1",
        ...env,
      },
      stdio: ["pipe", "pipe", "pipe"],
      // The frozen sidecar is a console binary; without this every launch
      // flashes a console window on Windows.
      windowsHide: true,
    });
    this.child = child;

    child.on("error", (err) => {
      console.error(`sidecar failed to start: ${err.message}`);
      this.markDown();
    });
    // Writing to a dead sidecar's stdin raises EPIPE asynchronously; nothing is
    // ever written, but an unhandled stream error would take this process down.
    child.stdin?.on("error", () => {});

    if (child.stdout) {
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
      lines.on("line", (line) => {
        const endpoint = parseHandshake(line);
        if (endpoint) {
          console.info(`sidecar ready on port ${endpoint.port}`);
          this.current = endpoint;
          this.events.ready(endpoint);
        }
      });
      lines.on("close", () => {
        console.warn("sidecar stdout closed; process has exited");
        this.markDown();
      });
    }

    if (child.stderr) {
      const lines = createInterface({ input: child.stderr, crlfDelay: Infinity });
      lines.on("line", (line) => console.info(`[sidecar] ${line}`));
    }
  }

  /** Spawned and not yet exited. */
  get running(): boolean {
    return this.child !== null && !exited(this.child);
  }

  /**
   * Let the sidecar shut itself down, then kill it if it has not by `graceMs`.
   * After the kill it waits at most `killWaitMs` for the exit, then lets go of the child.
   * A second call while one is under way waits for the same shutdown.
   *
   * For quitting and for handing the install over to an updater, where a plain
   * kill is not enough: closing stdin runs the sidecar's normal shutdown, the
   * same on every platform, which closes the ports and the database and stops
   * the `arduino-cli` daemon and waits for it (an installer that starts first
   * finds `arduino-cli.exe` still locked).
   */
  stop(graceMs: number, killWaitMs = KILL_WAIT_MS): Promise<void> {
    this.stopping ??= this.stopChild(graceMs, killWaitMs).finally(() => {
      this.stopping = null;
    });
    return this.stopping;
  }

  private async stopChild(graceMs: number, killWaitMs: number): Promise<void> {
    const child = this.child;
    if (!child || exited(child)) return;
    const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.stdin?.end();
    let timeout: NodeJS.Timeout | undefined;
    const timer = new Promise<"timeout">((resolve) => {
      timeout = setTimeout(() => resolve("timeout"), graceMs);
    });
    const outcome = await Promise.race([gone, timer]);
    clearTimeout(timeout);
    if (outcome === "timeout") {
      console.warn(`sidecar still running after ${graceMs} ms; killing it`);
      // SIGKILL, not the default SIGTERM: on macOS and Linux the sidecar
      // answers SIGTERM by starting the very shutdown that has stalled.
      // (On Windows every signal is TerminateProcess.)
      child.kill("SIGKILL");
      // A process stuck in uninterruptible I/O never delivers `exit`; the quit goes ahead regardless.
      let killTimeout: NodeJS.Timeout | undefined;
      const killTimer = new Promise<"timeout">((resolve) => {
        killTimeout = setTimeout(() => resolve("timeout"), killWaitMs);
      });
      const killed = await Promise.race([gone, killTimer]);
      clearTimeout(killTimeout);
      if (killed === "timeout") console.warn(`sidecar did not exit ${killWaitMs} ms after SIGKILL; giving up on it`);
    }
    this.child = null;
  }

  /**
   * On the shell's own exit, which cannot wait: the sidecar must never outlive
   * the shell holding serial ports. An ordinary quit has already run `stop`.
   */
  shutdown(): void {
    const child = this.child;
    this.child = null;
    if (!child || exited(child)) return;
    child.stdin?.end();
    child.kill();
  }

  private markDown(): void {
    this.current = null;
    if (this.downSent) return;
    this.downSent = true;
    this.events.down();
  }
}

/** How long `stop` waits for the exit after SIGKILL before giving up on a child stuck in the kernel. */
const KILL_WAIT_MS = 2000;

function exited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}
