/**
 * The session log as a printable document — a plain-data model the PDF
 * renders (`DATA.md#exporting-a-log`). Pure, so what a page says is tested
 * here and the renderer only lays it out; and built from the same helpers the
 * screen uses, so the PDF can't drift from the Log it was exported from.
 */

import {
  conditionColumns,
  conditionFor,
  conditionName,
  rewardedOfSampled,
  runEnd,
  sessionFalseStartsOf,
  sessionRunsOf,
  unscoredReason,
  wellGroups,
  type ConditionColumn,
} from "@/features/analytics/session";
import type {
  AnalyticsSummary,
  AnswerSide,
  RunSummary,
  SessionListItem,
  TrialOutcomes,
} from "@/features/analytics/types";
import { boxText, changeParts, unknownParams, unknownParamsNote } from "./changes";
import { elapsedSeconds, formatDuration, formatOffset, longDate, shortTime, wallClock } from "./clock";
import { formatDelta, formatGrams, formatShare, readWeight } from "./health";
import { firstMonday, oldestFirst } from "./pages";
import { GRADE_LABEL, sessionVerdicts } from "./signal";
import type { LogbookEntry } from "./store";
import type { NoteScope, NoteTag, SessionNote } from "./types";
import { WORKDAYS, mondayOf, weekDays, weekNumber, weekSpan, weekday } from "./weeks";

export const TAG_LABEL: Record<NoteTag, string> = {
  observation: "Observation",
  intervention: "Intervention",
  hardware: "Hardware",
  "animal-health": "Animal health",
  "protocol-deviation": "Protocol deviation",
};

const STATUS_LABEL: Record<SessionListItem["status"], string> = {
  running: "Running",
  configuring: "Setting up",
  completed: "Completed",
  aborted: "Abandoned",
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export interface DocNote {
  offset: string;
  time: string;
  tag: string;
  scope: string;
  body: string;
  flag: string | null;
}

export interface DocCell {
  /** R/A: rewarded over administered (sampled to completion). */
  counts: string;
  rate: string;
  /** Under the cohort's minimum — printed, and marked as thin. */
  thin: boolean;
}

export interface DocPerformance {
  /** The conditions after the pooled "all trials" group, each with its onset code. */
  conditions: Array<{ name: string; code: string | null }>;
  /** The header row naming each well over its conditions; null when none is known. */
  wells: Array<{ label: string; span: number }> | null;
  rows: Array<{ animal: string; start: string; end: string; cells: DocCell[]; note: string | null }>;
}

export interface DocSession {
  id: string;
  title: string;
  date: string;
  longDate: string;
  status: string;
  start: string;
  end: string;
  elapsed: string;
  setup: string | null;
  operator: string | null;
  summary: string | null;
  notes: DocNote[];
  performance: DocPerformance | null;
  changes: Array<{ animal: string; box: string; parts: string[] }>;
  /** Said once under the changes, not on each row (`unknownParamsNote`). */
  changesNote: string | null;
  /** The day's weigh-ins (`DATA.md#weigh-ins`); only animals weighed that day. */
  weights: DocWeight[];
  /** Each recorded animal's unit-like sites (`RECORDING.md#unit-like-sites`). */
  recording: DocRecording[];
}

export interface DocWeight {
  animal: string;
  weight: string;
  /** Since the weigh-in before, or a dash for the first on record. */
  change: string;
  /** Of the marked baseline: a share, "baseline" for the mark itself, or a dash. */
  share: string;
  low: boolean;
}

export interface DocRecording {
  animal: string;
  /** `9 / 16`, or the active count when no waveforms were measured. */
  sites: string;
  verdict: string;
}

function weightRows(entry: LogbookEntry, date: string, names: Map<string, string>): DocWeight[] {
  const rows: DocWeight[] = [];
  for (const [animalId, history] of entry.healthByAnimal) {
    const reading = readWeight(history, date);
    if (!reading.entry) continue;
    rows.push({
      animal: names.get(animalId) ?? animalId,
      weight: `${formatGrams(reading.entry.weightG)} g`,
      change: reading.deltaG === null ? "—" : formatDelta(reading.deltaG),
      share:
        reading.reference?.date === reading.entry.date
          ? "baseline"
          : reading.ofReference === null
            ? "—"
            : formatShare(reading.ofReference),
      low: reading.low,
    });
  }
  return rows.sort((a, b) => collator.compare(a.animal, b.animal));
}

function recordingRows(
  entry: LogbookEntry,
  sessionId: string,
  names: Map<string, string>,
): DocRecording[] {
  const verdicts = sessionVerdicts(entry.signalsBySession.get(sessionId) ?? []);
  return [...verdicts.values()]
    .map((verdict) => ({
      animal: names.get(verdict.animalId) ?? verdict.animalId,
      sites:
        verdict.basis === "waveforms"
          ? `${verdict.unitLike} / ${verdict.total} unit-like`
          : `${verdict.active} / ${verdict.total} active`,
      verdict: verdict.grade ? GRADE_LABEL[verdict.grade] : "waveforms not measured",
    }))
    .sort((a, b) => collator.compare(a.animal, b.animal));
}

export interface DocCohort {
  cohortName: string;
  exportedAt: string;
  span: string;
  sessions: DocSession[];
  noteCount: number;
  openFlags: Array<{ body: string; tag: string; scope: string; from: string }>;
  /** The filled-in log sheet the logbook opens with (`buildSheets`). */
  sheets: SheetPage[];
}

/**
 * Text the PDF's embedded faces can actually draw (`DATA.md#exporting-a-log`).
 *
 * The faces are Inter and JetBrains Mono's latin subsets, with Inter's
 * latin-ext and Greek as fallbacks. A character none of them has does not
 * fail: the engine falls through to a built-in face and prints *some other
 * glyph* — "≥ 3" came out "ꞓ3", legible enough to pass a glance and wrong.
 * So the common ones are spelled out, and anything else uncovered prints as a
 * visible "?" rather than as a plausible wrong character.
 */
const PRINT_MAP: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "⇒": "=>",
  "≈": "~",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
  "−": "-",
  "✓": "(ok)",
  "✗": "(x)",
};

/** What the embedded faces cover: latin, latin-ext, Greek, general punctuation. */
const COVERED =
  /[\u0000-\u02FF\u0370-\u03FF\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20C0\u2113\u2122\u2191\u2193\u2212\u2215]/u;

export function printable(text: string): string {
  let out = "";
  for (const char of text) {
    const mapped = PRINT_MAP[char];
    if (mapped !== undefined) out += mapped;
    else out += COVERED.test(char) ? char : "?";
  }
  return out;
}

/** Every string in a document model, made printable. */
export function forPrint<T>(value: T): T {
  if (typeof value === "string") return printable(value) as T;
  if (Array.isArray(value)) return value.map(forPrint) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, forPrint(v)]),
    ) as T;
  }
  return value;
}

export function scopeText(scope: NoteScope, names: Map<string, string>): string {
  if (scope.kind === "animal" && scope.animalId) return names.get(scope.animalId) ?? "unknown animal";
  if (scope.kind === "box" && scope.box !== null) return `Box ${scope.box}`;
  return "Session";
}

function noteRows(notes: readonly SessionNote[], names: Map<string, string>): DocNote[] {
  return [...notes]
    .sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt))
    .map((note) => ({
      offset: formatOffset(note.offsetMs) || "—",
      time: wallClock(note.at),
      tag: TAG_LABEL[note.tag] ?? note.tag,
      scope: scopeText(note.scope, names),
      body: note.body,
      flag: note.carryForward
        ? note.resolvedAt
          ? `resolved ${wallClock(note.resolvedAt)}`
          : "carry forward"
        : null,
    }));
}

function cell(outcomes: TrialOutcomes | null, minCounted: number): DocCell {
  if (!outcomes) return { counts: "—", rate: "—", thin: false };
  const p = outcomes.pRewarded;
  return {
    counts: rewardedOfSampled(outcomes),
    rate: p === null ? "—" : `${Math.round(p * 100)}%`,
    // A thin rate is flagged; no rate at all has nothing to flag.
    thin: p !== null && outcomes.administered < minCounted,
  };
}

export function performanceOf(
  summary: AnalyticsSummary,
  sessionId: string,
  names: Map<string, string>,
): DocPerformance | null {
  const counted = sessionRunsOf(summary, sessionId);
  // Printed after the counted runs and labelled, as on screen: set aside,
  // never dropped (`ANALYTICS.md#false-starts`).
  const setAside = sessionFalseStartsOf(summary, sessionId);
  const runs = [...counted, ...setAside];
  if (runs.length === 0) return null;
  const columns = conditionColumns(counted, summary.profileGroups);
  const min = summary.minCountedTrials;
  const animalNames = new Map(summary.animals.map((a) => [a.id, a.name]));
  return {
    conditions: columns.map((c) => ({
      name: conditionName(c.label),
      code: c.triggerCode === null ? null : String(c.triggerCode),
    })),
    wells: wellGroups(columns)?.map(({ label, span }) => ({ label, span })) ?? null,
    rows: runs.map((run) => ({
      animal: names.get(run.animalId) ?? animalNames.get(run.animalId) ?? run.animalId,
      start: wallClock(run.startedAt),
      // The screen's rule: a recovered run's end is derived from the recorded
      // stream's own span, and marked "~" (`DATA.md#orphan-adoption`).
      end: (() => {
        const end = runEnd(run);
        return end.derived ? `~${end.text}` : end.text;
      })(),
      cells: [
        cell(run.outcomes, min),
        ...columns.map((column) => cell(conditionFor(run, column)?.outcomes ?? null, min)),
      ],
      note: run.falseStart
        ? "false start — set aside, counted nowhere"
        : run.status === "ok"
          ? null
          : (run.detail ?? "not scored"),
    })),
  };
}

export function buildSession(
  session: SessionListItem,
  entry: LogbookEntry,
  summary: AnalyticsSummary | null,
  names: Map<string, string>,
  now: Date,
): DocSession {
  return forPrint(sessionModel(session, entry, summary, names, now));
}

function sessionModel(
  session: SessionListItem,
  entry: LogbookEntry,
  summary: AnalyticsSummary | null,
  names: Map<string, string>,
  now: Date,
): DocSession {
  const live = session.status === "running";
  const open = session.clockEndedAt === null;
  const recovered = session.id.startsWith("adopted:");
  // A recovered session's end is derived from its files' streams, never
  // recorded, so it prints `~` as on screen (`DATA.md#the-session-clock`).
  const approx = recovered && !open ? "~" : "";
  const elapsed = elapsedSeconds(session.clockStartedAt, session.clockEndedAt, now);
  const log = entry.logs.get(session.id) ?? null;
  const changes = (entry.changesBySession.get(session.id) ?? [])
    .map((change) => ({
      animal: names.get(change.animalId) ?? change.animalId,
      box: boxText(change.box),
      parts: changeParts(change).map((p) => p.text),
    }))
    .concat(
      (entry.falseStartsBySession.get(session.id) ?? []).map((change) => ({
        animal: names.get(change.animalId) ?? change.animalId,
        box: boxText(change.box),
        parts: ["false start — set aside, compared with nothing"],
      })),
    )
    .sort((a, b) => collator.compare(a.animal, b.animal));
  return {
    id: session.id,
    title: `${session.prefixName}_${session.sessionNumber}`,
    date: session.date,
    longDate: longDate(session.date),
    status: recovered ? "Recovered from files" : STATUS_LABEL[session.status],
    start: wallClock(session.clockStartedAt),
    end: open ? (live ? "running" : "—") : approx + wallClock(session.clockEndedAt),
    elapsed: elapsed === null || (open && !live) ? "—" : approx + formatDuration(elapsed),
    setup:
      session.startedAt !== session.clockStartedAt
        ? `Set-up began ${wallClock(session.startedAt)}`
        : null,
    operator: log?.operator ?? null,
    summary: log?.summary ?? null,
    notes: noteRows(entry.notesBySession.get(session.id) ?? [], names),
    performance: summary ? performanceOf(summary, session.id, names) : null,
    changes,
    changesNote: unknownParamsNote(
      unknownParams(entry.changesBySession.get(session.id) ?? []),
    ),
    weights: weightRows(entry, session.date, names),
    recording: recordingRows(entry, session.id, names),
  };
}

/** The whole cohort, oldest session first — a notebook reads forwards. */
export function buildCohort(
  cohortName: string,
  entry: LogbookEntry,
  summary: AnalyticsSummary | null,
  names: Map<string, string>,
  now: Date,
): DocCohort {
  const ordered = oldestFirst(entry.sessions);
  const byId = new Map(entry.sessions.map((s) => [s.id, s]));
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  return forPrint({
    cohortName,
    exportedAt: now.toLocaleString("en-GB", { hour12: false }),
    span: first && last ? `${first.date} – ${last.date}` : "no sessions",
    sessions: ordered.map((s) => buildSession(s, entry, summary, names, now)),
    noteCount: [...entry.notesBySession.values()].reduce((n, list) => n + list.length, 0),
    openFlags: entry.openFlags.map((flag) => {
      const origin = byId.get(flag.sessionId);
      return {
        body: flag.body,
        tag: TAG_LABEL[flag.tag] ?? flag.tag,
        scope: scopeText(flag.scope, names),
        from: origin ? `${origin.prefixName}_${origin.sessionNumber} · ${origin.date}` : "an earlier session",
      };
    }),
    sheets: buildSheets(cohortName, entry, summary, names),
  });
}

/**
 * The lab's paper log sheet, filled in (`DATA.md#the-log-sheet`): the binder
 * page a printed log opens with, laid out like the hand-filled black-and-white
 * sheet so the two file side by side. A sheet is one real week: a block per
 * working day, Monday to Friday, and a row per rat. A day nothing ran on keeps
 * its block, dated and blank; a day's second session and a weekend session get
 * blocks of their own. So a session always lands on its week's sheet and its
 * day's block however often it is printed.
 *
 * Every odor, code and well comes from the runs (`conditionColumns`), never
 * from the template: a two-odor session prints two columns, a task that
 * cannot name its wells prints no well row.
 */
export interface SheetCount {
  rewarded: string;
  administered: string;
  /** Administered under the cohort's minimum: printed with a dagger, boxed. */
  thin: boolean;
}

export interface SheetTotal extends SheetCount {
  /** R/A over every odor, a whole percentage. */
  percent: string;
}

export interface SheetRow {
  /** Null when the rat has no scored run in the session: the row is left to write in. */
  total: SheetTotal | null;
  /** One per `SheetPage.odors`; null where the rat's task has no such odor. */
  odors: Array<SheetCount | null>;
  note: string;
}

export interface SheetBlock {
  sessionId: string;
  number: string;
  date: string;
  start: string;
  end: string;
  boxes: string;
  note: string;
  /** One per `SheetPage.rats`, in that order. */
  rows: SheetRow[];
}

/** One block's place on a sheet: a day of the week, filled in or left to write in. */
export interface SheetSlot {
  /** The block's tab: `Mon`, `Mon 2` for a day's second session, "" for a spare block. */
  tab: string;
  /** The day the block is for, printed even when blank; "" for a spare or an undated session. */
  date: string;
  block: SheetBlock | null;
}

export interface SheetPage {
  /** Unique within an export: the week's Monday and the sheet's place in it. */
  key: string;
  /** Counted from the cohort's first week (`weekNumber`); null for undated sessions. */
  week: number | null;
  /** `30 Nov – 4 Dec 2026`, Monday to Friday. */
  span: string;
  /** This sheet's place in its week, from 1: a week takes more than one only when its blocks outnumber a page's. */
  part: number;
  parts: number;
  title: string;
  cohort: string;
  sessions: string;
  odors: Array<{ name: string; code: string }>;
  wells: Array<{ label: string; span: number; side: AnswerSide | null }> | null;
  rats: string[];
  /** The weigh-in day the weight row reads, or "" when none of the page's days has one. */
  weighedOn: string;
  /** Grams per rat on `weighedOn`, "" where the rat was not weighed. */
  weights: string[];
  /** `SHEET.sessions(rats)` long: the week's days in order, then spare blocks. */
  blocks: SheetSlot[];
  /** Session and box notes, one per ruled line, the last saying what did not fit. */
  notes: string[];
  minCounted: number | null;
}

/**
 * The sheet's fixed proportions, as the template draws them. The table is
 * `TABLE_ROWS` rows of the smallest row that still writes in comfortably;
 * blocks are dropped from a page before its rows get smaller than that.
 */
export const SHEET = {
  maxSessions: 5,
  noteRows: 3,
  headerRows: 3,
  tableRows: 42,
  sessions(rats: number): number {
    const fit = Math.floor((this.tableRows - this.headerRows - this.noteRows) / (rats + 1));
    return Math.max(1, Math.min(this.maxSessions, fit));
  },
} as const;

/**
 * Odor names short enough for the sheet's narrow columns. Within one well, the
 * prefix its odors share up to a `-`, `_` or `:` (`GR-` of `GR-Sandalwood`,
 * `GR-Pine`) only repeats the well's head, so it is dropped. Names without
 * such a prefix keep their name (a two-odor task's `Odor 1` on the same page),
 * and a space is not a separator: `Odor 1`, `Odor 2` would be left as bare
 * numbers that read as codes. Display only; the session pages print in full.
 */
export function sheetOdorNames(columns: ConditionColumn[]): string[] {
  const names = columns.map((c) => conditionName(c.label));
  const out = [...names];
  let start = 0;
  while (start < columns.length) {
    let end = start;
    while (end + 1 < columns.length && columns[end + 1]!.side === columns[start]!.side) end++;
    const prefixed = names
      .map((name, i) => ({ name, i }))
      .slice(start, end + 1)
      .filter(({ name }) => /[-_:]/.test(name));
    if (prefixed.length > 1 && columns[start]!.side !== null) {
      let shared = prefixed[0]!.name;
      for (const { name } of prefixed) while (!name.startsWith(shared)) shared = shared.slice(0, -1);
      const cut = Math.max(...["-", "_", ":"].map((sep) => shared.lastIndexOf(sep))) + 1;
      if (cut > 0 && prefixed.every(({ name }) => name.length > cut)) {
        for (const { name, i } of prefixed) out[i] = name.slice(cut);
      }
    }
    start = end + 1;
  }
  return out;
}

/** `1–4, 6`: the boxes a session ran on, as ranges. */
export function boxRanges(boxes: readonly number[]): string {
  const sorted = [...new Set(boxes)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j;
  }
  return parts.join(", ");
}

/** R and A summed over the runs that have them; null when none was scored. */
function pooled(outcomes: Array<TrialOutcomes | null | undefined>): { r: number; a: number } | null {
  const scored = outcomes.filter((o): o is TrialOutcomes => !!o);
  if (scored.length === 0) return null;
  return {
    r: scored.reduce((n, o) => n + o.rewarded, 0),
    a: scored.reduce((n, o) => n + o.administered, 0),
  };
}

function sheetCount(tally: { r: number; a: number }, min: number): SheetCount {
  return {
    rewarded: String(tally.r),
    administered: String(tally.a),
    thin: tally.a > 0 && tally.a < min,
  };
}

function sheetRow(
  counted: RunSummary[],
  setAside: RunSummary[],
  columns: ConditionColumn[],
  min: number,
  animalNotes: string[],
): SheetRow {
  const total = pooled(counted.map((run) => run.outcomes));
  const notes = [
    counted.length > 1 ? `${counted.length} runs pooled` : null,
    ...counted.map((run) => (run.status === "ok" ? null : `not scored: ${unscoredReason(run)}`)),
    setAside.length > 0
      ? `${setAside.length === 1 ? "false start" : `${setAside.length} false starts`} set aside`
      : null,
    ...animalNotes,
  ].filter((n): n is string => !!n);
  return {
    total: total && {
      ...sheetCount(total, min),
      percent: total.a > 0 ? `${Math.round((total.r / total.a) * 100)}` : "—",
    },
    odors: columns.map((column) => {
      const tally = pooled(counted.map((run) => conditionFor(run, column)?.outcomes));
      return tally && sheetCount(tally, min);
    }),
    note: notes.join("; "),
  };
}

function sheetBlock(
  session: SessionListItem,
  entry: LogbookEntry,
  summary: AnalyticsSummary | null,
  rats: Array<{ id: string; name: string }>,
  columns: ConditionColumn[],
): SheetBlock {
  const counted = summary ? sessionRunsOf(summary, session.id) : [];
  const setAside = summary ? sessionFalseStartsOf(summary, session.id) : [];
  const min = summary?.minCountedTrials ?? 0;
  const open = session.clockEndedAt === null;
  const approx = session.id.startsWith("adopted:") && !open ? "~" : "";
  const log = entry.logs.get(session.id) ?? null;
  const notes = entry.notesBySession.get(session.id) ?? [];
  return {
    sessionId: session.id,
    number: session.sessionNumber,
    date: session.date,
    start: shortTime(session.clockStartedAt),
    end: open ? (session.status === "running" ? "running" : "") : approx + shortTime(session.clockEndedAt),
    boxes: boxRanges(
      [...counted, ...setAside].flatMap((run) => (run.boxNumber === null ? [] : [run.boxNumber])),
    ),
    note: [log?.operator, log?.summary].filter(Boolean).join(" · "),
    rows: rats.map((rat) =>
      sheetRow(
        counted.filter((run) => run.animalId === rat.id),
        setAside.filter((run) => run.animalId === rat.id),
        columns,
        min,
        notes
          .filter((note) => note.scope.kind === "animal" && note.scope.animalId === rat.id)
          .map((note) => note.body),
      ),
    ),
  };
}

/** The rats a sheet has rows for: every animal that ran in the cohort's
 *  sessions, or the roster before any has. */
function sheetRats(
  entry: LogbookEntry,
  summary: AnalyticsSummary | null,
  names: Map<string, string>,
): Array<{ id: string; name: string }> {
  const ids = new Set(entry.sessions.map((s) => s.id));
  const ran = summary
    ? [...summary.runs, ...summary.falseStarts].filter((run) => ids.has(run.sessionId)).map((run) => run.animalId)
    : [];
  const animalNames = new Map(summary?.animals.map((a) => [a.id, a.name]) ?? []);
  const chosen = ran.length > 0 ? [...new Set(ran)] : [...names.keys()];
  return chosen
    .map((id) => ({ id, name: names.get(id) ?? animalNames.get(id) ?? id }))
    .sort((a, b) => collator.compare(a.name, b.name));
}

function sheetWeights(
  entry: LogbookEntry,
  rats: Array<{ id: string }>,
  days: string[],
): { weighedOn: string; weights: string[] } {
  const latest = [...days]
    .sort()
    .reverse()
    .find((day) => rats.some((rat) => (entry.healthByAnimal.get(rat.id) ?? []).some((h) => h.date === day)));
  if (!latest) return { weighedOn: "", weights: rats.map(() => "") };
  return {
    weighedOn: latest,
    weights: rats.map((rat) => {
      const reading = (entry.healthByAnimal.get(rat.id) ?? []).find((h) => h.date === latest);
      return reading ? formatGrams(reading.weightG) : "";
    }),
  };
}

function sheetNotes(slots: WeekSlot[], entry: LogbookEntry, names: Map<string, string>): string[] {
  const lines = slots.flatMap(({ tab, session }) =>
    session
      ? noteRows(
          (entry.notesBySession.get(session.id) ?? []).filter((note) => note.scope.kind !== "animal"),
          names,
        ).map(
          (note) =>
            `${tab || `${session.prefixName}_${session.sessionNumber}`} ${note.offset === "—" ? note.time : note.offset} ${note.scope}: ${note.body}`,
        )
      : [],
  );
  if (lines.length <= SHEET.noteRows) return lines;
  const kept = lines.slice(0, SHEET.noteRows - 1);
  return [...kept, `+ ${lines.length - kept.length} more notes in the full log that follows`];
}

interface WeekSlot {
  tab: string;
  date: string;
  session: SessionListItem | null;
}

interface SheetWeek {
  /** The Monday that starts it; null for the sessions with no readable date. */
  monday: string | null;
  slots: WeekSlot[];
}

/**
 * The cohort's weeks that have sessions, in calendar order, each as its
 * blocks: every working day, each day's sessions in page order, a weekend
 * day only if something ran on it. Undated sessions come last, a block each.
 */
function sheetWeeks(sessions: readonly SessionListItem[]): SheetWeek[] {
  const ordered = oldestFirst(sessions);
  const byDay = new Map<string, SessionListItem[]>();
  const undated: SessionListItem[] = [];
  for (const session of ordered) {
    if (mondayOf(session.date) === null) undated.push(session);
    else byDay.set(session.date, [...(byDay.get(session.date) ?? []), session]);
  }
  const mondays = [...new Set([...byDay.keys()].map((date) => mondayOf(date)!))].sort();
  const weeks: SheetWeek[] = mondays.map((monday) => ({
    monday,
    slots: weekDays(monday).flatMap((date, index): WeekSlot[] => {
      const day = byDay.get(date) ?? [];
      const tab = weekday(date);
      if (day.length === 0) return index < WORKDAYS ? [{ tab, date, session: null }] : [];
      return day.map((session, k) => ({ tab: day.length > 1 ? `${tab} ${k + 1}` : tab, date, session }));
    }),
  }));
  if (undated.length > 0) {
    weeks.push({ monday: null, slots: undated.map((session) => ({ tab: "", date: "", session })) });
  }
  return weeks;
}

/**
 * The cohort's log sheet, a sheet per week that has sessions, oldest first;
 * or, given a session, just its week's — the sheet that replaces the one in
 * the binder.
 */
export function buildSheets(
  cohortName: string,
  entry: LogbookEntry,
  summary: AnalyticsSummary | null,
  names: Map<string, string>,
  onlySessionId: string | null = null,
): SheetPage[] {
  const rats = sheetRats(entry, summary, names);
  const perPage = SHEET.sessions(rats.length);
  const first = firstMonday(entry.sessions);
  const sheets: SheetPage[] = [];
  for (const week of sheetWeeks(entry.sessions)) {
    if (onlySessionId !== null && !week.slots.some((slot) => slot.session?.id === onlySessionId)) continue;
    const parts = Math.max(1, Math.ceil(week.slots.length / perPage));
    for (let part = 0; part < parts; part++) {
      const slots: WeekSlot[] = Array.from(
        { length: perPage },
        (_, i) => week.slots[part * perPage + i] ?? { tab: "", date: "", session: null },
      );
      const filled = slots.flatMap((slot) => (slot.session ? [slot.session] : []));
      const counted = summary ? filled.flatMap((s) => sessionRunsOf(summary, s.id)) : [];
      const columns = conditionColumns(counted, summary?.profileGroups ?? []);
      const head = filled[0];
      const tail = filled[filled.length - 1];
      sheets.push({
        key: `${week.monday ?? "undated"}:${part + 1}`,
        week: week.monday && first ? weekNumber(first, week.monday) : null,
        span: week.monday ? weekSpan(week.monday) : "Undated",
        part: part + 1,
        parts,
        title: [...new Set(filled.map((s) => s.prefixName))].join(" / ") || "Session log",
        cohort: cohortName,
        sessions:
          head && tail
            ? head === tail
              ? `${head.prefixName}_${head.sessionNumber}`
              : `${head.prefixName}_${head.sessionNumber} – ${tail.prefixName}_${tail.sessionNumber}`
            : "",
        odors: sheetOdorNames(columns).map((name, i) => ({
          name,
          code: columns[i]!.triggerCode === null ? "" : String(columns[i]!.triggerCode),
        })),
        wells: wellGroups(columns)?.map(({ label, span, side }) => ({ label, span, side })) ?? null,
        rats: rats.map((rat) => rat.name),
        // A weigh-in on a day nothing ran still belongs to its week.
        ...sheetWeights(entry, rats, week.monday ? weekDays(week.monday) : filled.map((s) => s.date)),
        blocks: slots.map((slot) => ({
          tab: slot.tab,
          date: slot.date,
          block: slot.session && sheetBlock(slot.session, entry, summary, rats, columns),
        })),
        notes: sheetNotes(slots, entry, names),
        minCounted: summary?.minCountedTrials ?? null,
      });
    }
  }
  return forPrint(sheets);
}

/** A week of the log, as the Week PDF prints it: its sheet, then each of its sessions' full logs. */
export interface DocWeek {
  /** The Monday that starts it, or the one session's date when that cannot be read. */
  monday: string;
  span: string;
  sessions: DocSession[];
  sheets: SheetPage[];
}

/** The week `sessionId` ran in: every session of that Monday-to-Sunday week, oldest first. */
export function buildWeek(
  cohortName: string,
  entry: LogbookEntry,
  summary: AnalyticsSummary | null,
  names: Map<string, string>,
  sessionId: string,
  now: Date,
): DocWeek | null {
  const session = entry.sessions.find((s) => s.id === sessionId);
  if (!session) return null;
  const monday = mondayOf(session.date);
  const sessions = monday
    ? oldestFirst(entry.sessions).filter((s) => mondayOf(s.date) === monday)
    : [session];
  return {
    monday: monday ?? session.date,
    span: printable(monday ? weekSpan(monday) : session.date),
    sessions: sessions.map((s) => buildSession(s, entry, summary, names, now)),
    sheets: buildSheets(cohortName, entry, summary, names, sessionId),
  };
}
