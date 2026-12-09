/**
 * A setup file (`TASKS.md#loading-a-setup-file`): one round's boxes, animals,
 * tasks and intended parameter values, written outside the app and loaded on
 * the Boxes step in place of typing them. Pure: `parseSetupFile` reads the
 * text, `planFromSetupFile` turns it into the round's `BoxMapping[]` and says
 * everything it left out. Nothing here starts a box.
 */

import { MAX_BOX, MIN_BOX, type Animal } from "@/features/cohorts/types";

import { placementOrder, rigDefaultsFor, type Profiles, type TaskDefaults } from "./placementWalk";
import { defaultConfig, type BoxMapping, type ConfigField, type TaskProfile } from "./types";

export const SETUP_FORMAT = "ephymeris-setup";
export const SETUP_VERSION = 1;

/** One line of a run's `changes`: shown in the review, never applied. */
export interface SetupChange {
  key: string;
  from: unknown;
  to: unknown;
  why: string;
}

export interface SetupRun {
  /** The roster name. */
  animal: string;
  box: number;
  round: number;
  /** The profile's `taskName`. */
  task: string;
  /** The full intended values, keyed by `metadataKey`. */
  params: Record<string, unknown>;
  changes: SetupChange[];
}

export interface SetupFile {
  cohort: string;
  prefix: string;
  sessionNumber: string;
  date: string;
  source: string;
  runs: SetupRun[];
}

export type ParsedSetupFile = { ok: true; file: SetupFile } | { ok: false; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function label(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function parseChange(value: unknown): SetupChange | null {
  if (!isRecord(value) || typeof value["key"] !== "string") return null;
  return { key: value["key"], from: value["from"], to: value["to"], why: label(value["why"] ?? "") };
}

function parseRun(value: unknown, index: number): SetupRun | string {
  const where = `Run ${index + 1}`;
  if (!isRecord(value)) return `${where} is not an object.`;
  const { animal, box, round, task, params, changes } = value;
  if (typeof animal !== "string" || animal.trim() === "") return `${where} names no animal.`;
  if (typeof task !== "string" || task.trim() === "") return `${where} (${animal}) names no task.`;
  if (typeof box !== "number") return `${where} (${animal}) has no box number.`;
  if (typeof round !== "number") return `${where} (${animal}) has no round number.`;
  if (!isRecord(params)) return `${where} (${animal}) has no params.`;
  return {
    animal: animal.trim(),
    box,
    round,
    task: task.trim(),
    params,
    changes: (Array.isArray(changes) ? changes : []).flatMap((c) => parseChange(c) ?? []),
  };
}

/** The file as written, or why it is refused: not JSON, another format or version, a run it cannot read. */
export function parseSetupFile(text: string): ParsedSetupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "This file is not JSON." };
  }
  if (!isRecord(raw) || raw["format"] !== SETUP_FORMAT) {
    return { ok: false, reason: `This is not a setup file: its format is not "${SETUP_FORMAT}".` };
  }
  if (raw["version"] !== SETUP_VERSION) {
    return {
      ok: false,
      reason: `Setup file version ${label(raw["version"])} is not one this app reads (version ${SETUP_VERSION}).`,
    };
  }
  if (!Array.isArray(raw["runs"])) return { ok: false, reason: "This setup file has no runs." };
  const runs: SetupRun[] = [];
  for (const [index, value] of raw["runs"].entries()) {
    const run = parseRun(value, index);
    if (typeof run === "string") return { ok: false, reason: run };
    runs.push(run);
  }
  const said = (key: string) => (raw[key] === undefined ? "" : label(raw[key]));
  return {
    ok: true,
    file: {
      cohort: said("cohort"),
      prefix: said("prefix"),
      sessionNumber: said("session_number"),
      date: said("date"),
      source: said("source"),
      runs,
    },
  };
}

/** `problem`: something was left out or does not match. `note`: worth knowing, nothing lost. */
export interface SetupMessage {
  level: "problem" | "note";
  text: string;
}

/** One box of the review: what Apply would put there. */
export interface SetupRow {
  mapping: BoxMapping;
  animal: string;
  task: string;
  /** How many of the file's values differ from what the box would start on anyway. */
  overrideCount: number;
  /** The file's `changes` for this run, one readable line each. */
  changes: string[];
}

export interface SetupPlan {
  /** The file's round being loaded, or null when it leaves nothing to run. */
  round: number | null;
  /** In box order. */
  rows: SetupRow[];
  messages: SetupMessage[];
}

/** What the open session expects the file to say. */
export interface SetupExpectation {
  cohortName: string;
  today: string;
  prefixName?: string;
  sessionNumber?: string;
}

export function setupMappings(plan: SetupPlan): BoxMapping[] {
  return placementOrder(plan.rows.map((row) => row.mapping));
}

export function changeLine(change: SetupChange): string {
  const why = change.why ? ` (${change.why})` : "";
  return `${change.key}: ${label(change.from)} → ${label(change.to)}${why}`;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A file value as the field's own type, or `undefined` when it is not one:
 * a wrong-typed value is left out and said, never sent for the board to clamp.
 * Range is checked apart, in `setupOverrides`.
 * A bool may be written 0 or 1, as a session's `params` record it.
 */
export function fieldValue(field: Pick<ConfigField, "type">, value: unknown): unknown {
  switch (field.type) {
    case "int":
      return typeof value === "number" && Number.isInteger(value) ? value : undefined;
    case "float":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "bool":
      if (typeof value === "boolean") return value;
      return value === 0 || value === 1 ? value === 1 : undefined;
    case "string":
      return typeof value === "string" ? value : undefined;
  }
}

export interface SetupOverrides {
  overrides: Record<string, unknown>;
  /** File keys the profile does not declare. */
  undeclared: string[];
  /** Declared keys whose file value is not the field's type. */
  mistyped: string[];
  /** Numeric values beyond the field's `min` or `max`, one readable phrase each. */
  outOfRange: string[];
}

/**
 * The overrides a run's `params` amount to: only the declared keys whose file
 * value differs from what the box starts on without them (`baseline`, the
 * profile and rig layers of `TASKS.md#three-layer-merge`). Compared once, here,
 * at load; the row keeps the differences and never the merged config.
 */
export function setupOverrides(
  profile: TaskProfile,
  baseline: Record<string, unknown>,
  params: Record<string, unknown>,
): SetupOverrides {
  const fields = new Map(profile.config.map((f) => [f.metadataKey, f]));
  const out: SetupOverrides = { overrides: {}, undeclared: [], mistyped: [], outOfRange: [] };
  for (const [key, raw] of Object.entries(params)) {
    const field = fields.get(key);
    if (!field) {
      out.undeclared.push(key);
      continue;
    }
    const value = fieldValue(field, raw);
    if (value === undefined) out.mistyped.push(key);
    else if (typeof value === "number" && field.min !== undefined && value < field.min) {
      out.outOfRange.push(`${key} ${value} is below its minimum ${field.min}`);
    } else if (typeof value === "number" && field.max !== undefined && value > field.max) {
      out.outOfRange.push(`${key} ${value} is above its maximum ${field.max}`);
    } else if (!Object.is(value, baseline[key])) out.overrides[key] = value;
  }
  return out;
}

/** The sketch whose profile carries this `taskName`, or why there is not exactly one. */
function sketchForTask(task: string, profiles: Profiles): string | { problem: string } {
  const paths = Object.entries(profiles)
    .filter(([, profile]) => profile != null && profile.taskName === task)
    .map(([path]) => path);
  if (paths.length === 1) return paths[0]!;
  return {
    problem: paths.length === 0 ? `no task is named "${task}"` : `${paths.length} tasks are named "${task}"`,
  };
}

/** The values that appear more than once. */
function repeated<T>(values: readonly T[]): Set<T> {
  const seen = new Set<T>();
  const twice = new Set<T>();
  for (const value of values) (seen.has(value) ? twice : seen).add(value);
  return twice;
}

/**
 * The round a setup file opens: the lowest of its rounds that still has an
 * animal that has not run in this session, each such animal on the file's box
 * and task with the file's values as overrides. A row that cannot be placed is
 * left out and said; a mismatched cohort, date, prefix or session number is
 * said and loaded anyway.
 *
 * `profiles` holds every offered sketch's profile, keyed by sketch path.
 */
export function planFromSetupFile(
  file: SetupFile,
  animals: readonly Pick<Animal, "id" | "name">[],
  profiles: Profiles,
  taskDefaults: TaskDefaults,
  ranAnimalIds: ReadonlySet<string>,
  expected: SetupExpectation,
): SetupPlan {
  const messages: SetupMessage[] = [];
  const problem = (text: string) => messages.push({ level: "problem", text });
  const note = (text: string) => messages.push({ level: "note", text });

  if (!sameName(file.cohort, expected.cohortName)) {
    problem(`The file is for cohort "${file.cohort}"; this session is "${expected.cohortName}".`);
  }
  if (file.date !== expected.today) problem(`The file is dated ${file.date || "nothing"}; today is ${expected.today}.`);
  if (expected.prefixName !== undefined && file.prefix !== expected.prefixName) {
    problem(`The file is for prefix "${file.prefix}"; this session is "${expected.prefixName}".`);
  }
  if (expected.sessionNumber !== undefined && file.sessionNumber !== expected.sessionNumber) {
    problem(`The file is for session ${file.sessionNumber || "?"}; this is session ${expected.sessionNumber}.`);
  }

  const known = file.runs.flatMap((run) => {
    const animal = animals.find((a) => sameName(a.name, run.animal));
    if (!animal) problem(`${run.animal} is not on this cohort's roster: left out.`);
    return animal ? [{ run, animal }] : [];
  });
  const waiting = known.filter(({ animal }) => !ranAnimalIds.has(animal.id));
  if (waiting.length === 0) {
    note("Every animal in this file has already run this session.");
    return { round: null, rows: [], messages };
  }

  const round = Math.min(...waiting.map(({ run }) => run.round));
  const now = waiting.filter(({ run }) => run.round === round);
  const later = waiting.filter(({ run }) => run.round !== round);
  const sharedBoxes = repeated(now.map(({ run }) => run.box));
  const listedTwice = repeated(now.map(({ animal }) => animal.id));
  const undeclared = new Map<string, Set<string>>();
  const rows: SetupRow[] = [];

  for (const { run, animal } of now) {
    const leftOut = (why: string) => problem(`${animal.name} (box ${run.box}): ${why}: left out.`);
    if (!Number.isInteger(run.box) || run.box < MIN_BOX || run.box > MAX_BOX) {
      leftOut(`there is no box ${run.box}`);
      continue;
    }
    if (listedTwice.has(animal.id)) {
      leftOut(`listed twice in round ${round}`);
      continue;
    }
    if (sharedBoxes.has(run.box)) {
      leftOut(`another animal is on box ${run.box} too`);
      continue;
    }
    const sketchPath = sketchForTask(run.task, profiles);
    if (typeof sketchPath !== "string") {
      leftOut(sketchPath.problem);
      continue;
    }
    const profile = profiles[sketchPath]!;
    const baseline = defaultConfig(profile, rigDefaultsFor(taskDefaults, sketchPath), {});
    const found = setupOverrides(profile, baseline, run.params);
    if (found.mistyped.length > 0) {
      problem(`${animal.name}: not a value its field takes, so left at the default: ${found.mistyped.join(", ")}.`);
    }
    if (found.outOfRange.length > 0) {
      problem(`${animal.name}: beyond its field's range, so left at the default: ${found.outOfRange.join("; ")}.`);
    }
    const ignored = undeclared.get(run.task) ?? new Set<string>();
    for (const key of found.undeclared) ignored.add(key);
    undeclared.set(run.task, ignored);
    rows.push({
      mapping: { box: run.box, animalId: animal.id, sketchPath, overrides: found.overrides },
      animal: animal.name,
      task: run.task,
      overrideCount: Object.keys(found.overrides).length,
      changes: run.changes.map(changeLine),
    });
  }

  for (const [task, keys] of undeclared) {
    if (keys.size > 0) note(`${task} does not declare, so ignored: ${[...keys].join(", ")}.`);
  }
  for (const waitingRound of [...new Set(later.map(({ run }) => run.round))].sort((a, b) => a - b)) {
    const names = later.filter(({ run }) => run.round === waitingRound).map(({ animal }) => animal.name);
    note(`Round ${waitingRound} waits: ${names.join(", ")}.`);
  }
  rows.sort((a, b) => a.mapping.box - b.mapping.box);
  return { round, rows, messages };
}

/** The folder inside a cohort's data folder where setup files are proposed. */
export const SETUP_FILE_FOLDER = ["_claude_daily_plan", "proposed"] as const;

/**
 * Where the file picker opens, best first: the proposals folder, then the
 * data folder itself. Joined with the separator the data folder already uses,
 * since it is a path on this machine.
 */
export function setupFileFolders(dataFolder: string): string[] {
  const separator = dataFolder.includes("\\") ? "\\" : "/";
  const root = dataFolder.replace(/[\\/]+$/, "");
  return [[root, ...SETUP_FILE_FOLDER].join(separator), dataFolder];
}
