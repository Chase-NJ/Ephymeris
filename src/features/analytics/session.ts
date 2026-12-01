/**
 * Pure helpers for the session summary panel (`DATA.md#pooling-across-tasks`).
 *
 * Kept free of React and of the store, like `view.ts`, and kept separate from
 * it because these answer a different question: `view.ts` serves the
 * across-session panels, all of which are scoped to one task profile; the
 * session summary deliberately is not. It shows **every animal that ran**,
 * whatever sketch its box carried and whether or not its file could be
 * decoded — a session that looks complete when it isn't is the failure these
 * helpers exist to prevent.
 */

import type {
  AnalyticsSummary,
  AnswerSide,
  ConditionOutcomes,
  ProfileGroup,
  RunSummary,
  TrialOutcomes,
} from "./types";
import { OUTCOME_ORDER, OUTCOME_STYLE, type OutcomeKey } from "./view";

/**
 * Numeric-aware and case-insensitive, so `remy2` precedes `remy10` — a plain
 * `localeCompare` sorts them the other way, and a rack of animals named
 * `name<number>` is the common case, not the edge case.
 */
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/**
 * Every counted run in the session — **no profile filter, no status filter** —
 * sorted by animal name, then start time so a restart pair keeps its own order.
 * False starts are not here; `sessionFalseStartsOf` lists them.
 *
 * The strategy planes stay profile-scoped internally, because metrics from
 * different tasks are not comparable. This panel is a roll call, not a
 * comparison of metrics: an animal that ran a different sketch that morning,
 * or whose file can't be read, still *ran*, and dropping it silently is how a
 * session looks complete when it isn't.
 */
export function sessionRunsOf(
  summary: AnalyticsSummary,
  sessionId: string,
): RunSummary[] {
  return sortRuns(
    summary,
    summary.runs.filter((run) => run.sessionId === sessionId),
  );
}

/**
 * The session's runs set aside as false starts (`ANALYTICS.md#false-starts`), in
 * the same order as `sessionRunsOf`. Never mixed into that list: every panel
 * that reads it would otherwise have to remember to skip them.
 */
export function sessionFalseStartsOf(
  summary: AnalyticsSummary,
  sessionId: string,
): RunSummary[] {
  return sortRuns(
    summary,
    summary.falseStarts.filter((run) => run.sessionId === sessionId),
  );
}

/**
 * Per animal, every run of the session — counted and set aside, in start
 * order — for each animal that ran more than once or has a run set aside.
 * The rows the false-start ruling is made on.
 */
export function restartsOf(
  summary: AnalyticsSummary,
  sessionId: string,
): { animalId: string; runs: RunSummary[] }[] {
  const all = sortRuns(summary, [
    ...summary.runs.filter((run) => run.sessionId === sessionId),
    ...summary.falseStarts.filter((run) => run.sessionId === sessionId),
  ]);
  const byAnimal = new Map<string, RunSummary[]>();
  for (const run of all) {
    const list = byAnimal.get(run.animalId) ?? [];
    list.push(run);
    byAnimal.set(run.animalId, list);
  }
  return [...byAnimal.entries()]
    .filter(([, runs]) => runs.length > 1 || runs.some((run) => run.falseStart))
    .map(([animalId, runs]) => ({ animalId, runs }));
}

function sortRuns(summary: AnalyticsSummary, runs: RunSummary[]): RunSummary[] {
  const names = new Map(summary.animals.map((animal) => [animal.id, animal.name]));
  return [...runs].sort((a, b) => {
    const byName = collator.compare(
      names.get(a.animalId) ?? a.animalId,
      names.get(b.animalId) ?? b.animalId,
    );
    return byName !== 0 ? byName : a.startedAt.localeCompare(b.startedAt);
  });
}

/** One condition column of the session table — Go-R, Go-L, or whatever the
 *  session's tasks declare. */
export interface ConditionColumn {
  metricId: string;
  label: string;
  triggerCode: number | null;
  /** The well this condition pays at, from its metric's own `answerSide`;
   *  null when the profile cannot prove one. */
  side: AnswerSide | null;
}

/** The order the wells are printed in: the right well first, as on the
 *  lab's paper log sheet, then the left, then answers that are not a well. */
const SIDE_ORDER: readonly (AnswerSide | null)[] = ["right", "left", "withhold", "port", null];

/**
 * The union of conditions across the session's runs — **derived from the task
 * profiles, never written down** — grouped by the well each pays at (right,
 * then left, then the rest), first-seen authored order within a well. On the
 * shipped two-odor tasks this yields exactly Go-R and Go-L; on the eight-odor
 * task, its four right-well odors and then its four left-well ones. A run whose
 * task doesn't declare a column simply dashes it.
 *
 * `run.conditions` is the source of truth (it carries id, label and trigger
 * together), its side read off the run's metric of the same id;
 * `ProfileGroup.metrics` fills in for a run whose outcomes are null, since its
 * `conditions` is empty exactly then and its declared metrics still name real
 * columns.
 */
export function conditionColumns(
  runs: RunSummary[],
  profileGroups: ProfileGroup[],
): ConditionColumn[] {
  const seen = new Map<string, ConditionColumn>();
  for (const run of runs) {
    for (const condition of run.conditions) {
      if (!seen.has(condition.metricId)) {
        seen.set(condition.metricId, {
          metricId: condition.metricId,
          label: condition.label,
          triggerCode: condition.triggerCode,
          side: run.metrics.find((m) => m.id === condition.metricId)?.answerSide ?? null,
        });
      }
    }
    if (run.conditions.length === 0 && run.profileHash !== null) {
      const group = profileGroups.find((g) => g.hash === run.profileHash);
      for (const metric of group?.metrics ?? []) {
        if (!seen.has(metric.id)) {
          seen.set(metric.id, {
            metricId: metric.id,
            label: metric.label,
            triggerCode: null,
            side: metric.answerSide,
          });
        }
      }
    }
  }
  const columns = [...seen.values()];
  return SIDE_ORDER.flatMap((side) => columns.filter((column) => column.side === side));
}

/** A run of adjacent columns sharing one well, for a header row above them. */
export interface WellGroup {
  side: AnswerSide | null;
  /** Empty for columns whose side is unknown: nothing true to print. */
  label: string;
  span: number;
}

export const WELL_LABEL: Record<AnswerSide, string> = {
  right: "Right well →",
  left: "← Left well",
  withhold: "No-go",
  port: "Port",
};

/**
 * The header row over the condition columns, which `conditionColumns` has
 * already put well by well. Null when no column knows its well, so a task that
 * cannot say draws no empty row.
 */
export function wellGroups(columns: ConditionColumn[]): WellGroup[] | null {
  const groups: WellGroup[] = [];
  for (const column of columns) {
    const last = groups.at(-1);
    if (last && last.side === column.side) last.span += 1;
    else
      groups.push({
        side: column.side,
        label: column.side ? WELL_LABEL[column.side] : "",
        span: 1,
      });
  }
  return groups.some((group) => group.side !== null) ? groups : null;
}

/**
 * The log sheet's R/A, rewarded over administered (sampled to completion):
 * the counts behind `pRewarded`, printed so a rate is never read without them.
 */
export function rewardedOfSampled(outcomes: TrialOutcomes): string {
  return `${outcomes.rewarded}/${outcomes.administered}`;
}

/**
 * The condition's own name, out of the metric label that carries it.
 *
 * A metric label is a sentence about a probability — `P(right well | Go
 * right)` — because that is what it titles on a chart axis. A *column group*
 * is not a probability; it is the condition, and the two numbers under it are
 * its count and its rate. So the header wants the operator's own name for the
 * trial type, which is the conditioning half of that sentence.
 *
 * **Display only, never identity.** `metricId` remains what a column is keyed
 * and matched on; this only decides what is printed above it, and the full
 * label stays on hover. Every label the app builds — generated (`generate.py`)
 * and inferred (`infer.py`) alike — has this shape; an authored `task.json`
 * carrying something else keeps its label whole rather than being cut wrongly.
 */
export function conditionName(label: string): string {
  const trimmed = label.trim();
  const bar = trimmed.indexOf("|");
  if (bar < 0 || !trimmed.endsWith(")")) return trimmed;
  // To the LAST paren, not the first: a condition may well be called
  // "Go left (odor 4)", and cutting at the first would drop half its name.
  return trimmed.slice(bar + 1, -1).trim() || trimmed;
}

/**
 * Local wall-clock time of an ISO instant, or an em-dash. The stored strings
 * are UTC-offset ISO (`sessions/repository.py`), so `Date` renders them in
 * this machine's zone — which is what "when did remy1 start" means to the
 * person who was in the room. Same convention as the session dock and
 * Mission Control clocks.
 */
export function formatClock(iso: string | null): string {
  if (!iso) return "—";
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return "—";
  return when.toLocaleTimeString("en-GB", { hour12: false });
}

/** A clock reading and whether it had to be derived. */
export interface RunClock {
  text: string;
  /** True when the time is start + recorded span rather than a stored end. */
  derived: boolean;
  title: string;
}

/**
 * When this animal's run ended.
 *
 * An adopted archive run carries no `endedAt` — the folder name records when
 * a session started and nothing records when it stopped
 * (`DATA.md#orphan-adoption`). But the file itself does: `durationMs` is the
 * span of the recorded stream, so start plus span *is* the end of recording.
 * Derived rather than dashed, and marked `~` with the reason on hover, because
 * "the archive predates end times" is a fact about the record and an empty
 * column is not the honest way to say it.
 */
export function runEnd(run: RunSummary): RunClock {
  if (run.endedAt) {
    return { text: formatClock(run.endedAt), derived: false, title: "recorded end" };
  }
  const start = run.startedAt ? new Date(run.startedAt) : null;
  if (start && !Number.isNaN(start.getTime()) && run.durationMs !== null) {
    return {
      text: formatClock(new Date(start.getTime() + run.durationMs).toISOString()),
      derived: true,
      title:
        "No end time was recorded — this is the start plus the recorded stream's own span",
    };
  }
  return { text: "—", derived: false, title: "no end time recorded" };
}

/** One stacked-bar segment, in the fixed order of
 *  `ANALYTICS.md#rewarded-and-response-accuracy`. */
export interface OutcomePart {
  key: OutcomeKey;
  value: number;
  fill: string;
  label: string;
}

/**
 * The outcome buckets as bar segments, in `OUTCOME_ORDER`, zero-width entries dropped. One
 * definition shared by the per-odor bars, the run-level bar and the detail
 * views, so "the odor rows sum to the run bar" is true by construction.
 */
export function outcomeParts(outcomes: TrialOutcomes): OutcomePart[] {
  return OUTCOME_ORDER.map((key) => ({ key, value: outcomes[key] ?? 0 }))
    .filter((part) => part.value > 0)
    .map((part) => ({
      ...part,
      fill: OUTCOME_STYLE[part.key].fill,
      label: OUTCOME_STYLE[part.key].label,
    }));
}

/**
 * Why a run can't be scored, in words an operator can act on. `run.detail`
 * carries the reader's own message for a damaged file; `no-metrics`
 * means the sketch has no task profile, which is a fact about the task rather
 * than a fault in the data.
 */
export function unscoredReason(run: RunSummary): string | null {
  if (run.status === "ok") return null;
  if (run.detail) return run.detail;
  if (run.status === "no-metrics") return "no task profile — nothing to score";
  if (run.status === "missing") return "session file is missing";
  return "session file could not be read";
}

/** The condition entry a table cell reads, or null for a dashed cell. */
export function conditionFor(
  run: RunSummary,
  column: ConditionColumn,
): ConditionOutcomes | null {
  return run.conditions.find((c) => c.metricId === column.metricId) ?? null;
}

/* `programOf` moved to `view.ts`: the across-session panels label their tasks
 * with the same name this panel prints, and one definition is what keeps the
 * two from drifting. Re-exported so the session components' imports still read
 * from the module that owns the rest of their helpers. */
export { programOf } from "./view";

/**
 * The session table's columns (`DATA.md#analytics-views`), as one CSS grid
 * template shared by the header and every row.
 *
 * **One column per condition**, its cell stacking the rewarded share over the
 * sampled count, and the animal's clock and program folded into its own cell —
 * so the table grows by one narrow column per condition instead of a pair of
 * wide ones. Ten conditions fit the Log's readout (about 770px) and Analytics'
 * session panel without a horizontal scroll (`TABLE_FITS_CONDITIONS`); fewer
 * get roomier columns, never wider than reads well.
 *
 * **Narrower than that, the table shrinks rather than scrolls.** The minimum
 * widths are set at the table's full type size (`TABLE_TYPE.base`) and held as
 * multiples of `--cell`, the table's own type size, which `tableFit` takes
 * from the width the table is given — down to `TABLE_TYPE.floor`, where the
 * wrapper scrolls after all. Every row is its own grid, so the multiples, not
 * `em`, are what keep their columns aligned whatever text size a row sets.
 */
export const TABLE_COLUMNS = {
  animal: { min: 136, max: "1fr" },
  pooled: { min: 54, max: 72 },
  condition: { min: 46, max: 76 },
  gap: 6,
} as const;

/** The table's type size in px: as designed, and the smallest it shrinks to. */
export const TABLE_TYPE = { base: 11, floor: 9.5 } as const;

/** The design target the widths are chosen for — pinned by a test. */
export const TABLE_FITS_CONDITIONS = 10;

function cells(px: number): string {
  return `calc(var(--cell)*${+(px / TABLE_TYPE.base).toFixed(4)})`;
}

export function tableTemplate(conditionCount: number): string {
  const { animal, pooled, condition } = TABLE_COLUMNS;
  return [
    `minmax(${cells(animal.min)},${animal.max})`,
    `minmax(${cells(pooled.min)},${pooled.max}px)`,
    ...Array.from({ length: conditionCount }, () => `minmax(${cells(condition.min)},${condition.max}px)`),
  ].join(" ");
}

/** The narrowest the table can be at its full type size; narrower, it shrinks. */
export function tableMinWidth(conditionCount: number): number {
  const { animal, pooled, condition, gap } = TABLE_COLUMNS;
  return animal.min + pooled.min + conditionCount * condition.min + (conditionCount + 1) * gap;
}

/**
 * How the table fits its wrapper (a `container-type: inline-size` box): the
 * columns' minimum widths in units of the type size (`cells`) plus the fixed
 * gaps (`gapsPx`), and the style that sets `--cell` to the size those fill
 * `100cqi` at, between `TABLE_TYPE.floor` and `TABLE_TYPE.base`.
 */
export function tableFit(conditionCount: number): {
  cells: number;
  gapsPx: number;
  style: Record<string, string>;
} {
  const { animal, pooled, condition, gap } = TABLE_COLUMNS;
  const fitCells = +((animal.min + pooled.min + conditionCount * condition.min) / TABLE_TYPE.base).toFixed(4);
  const gapsPx = (conditionCount + 1) * gap;
  const cell = `clamp(${TABLE_TYPE.floor}px, calc((100cqi - ${gapsPx}px) / ${fitCells}), ${TABLE_TYPE.base}px)`;
  return {
    cells: fitCells,
    gapsPx,
    style: {
      "--cell": cell,
      fontSize: "var(--cell)",
      minWidth: `calc(var(--cell) * ${fitCells} + ${gapsPx}px)`,
    },
  };
}

/** `09:00:00` → `09:00`, for the compact clock under an animal's name. */
export function shortClock(text: string): string {
  return /^\d{2}:\d{2}:\d{2}$/.test(text) ? text.slice(0, 5) : text;
}
