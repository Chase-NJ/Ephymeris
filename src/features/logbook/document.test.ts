import { describe, expect, it } from "vitest";

import type {
  AnalyticsSummary,
  RunSummary,
  SessionListItem,
  TrialOutcomes,
} from "@/features/analytics/types";
import {
  boxRanges,
  buildSession,
  buildSheets,
  buildWeek,
  forPrint,
  performanceOf,
  SHEET,
  sheetOdorNames,
} from "./document";
import { indexLogbook } from "./store";
import type { SessionNote } from "./types";

const SESSION: SessionListItem = {
  id: "s1",
  cohortId: "c",
  prefixName: "2O-Bdisc",
  sessionNumber: "14",
  date: "2026-10-02",
  startedAt: "2026-10-02T08:50:00Z",
  endedAt: "2026-10-02T10:30:00Z",
  clockStartedAt: "2026-10-02T09:00:00Z",
  clockEndedAt: "2026-10-02T09:56:00Z",
  status: "completed",
  folderPath: "/x",
  ordinal: 14,
  rounds: [],
};

function note(id: string, at: string, offsetMs: number | null, extra: Partial<SessionNote> = {}): SessionNote {
  return {
    id,
    sessionId: "s1",
    cohortId: "c",
    at,
    createdAt: at,
    editedAt: null,
    tag: "hardware",
    scope: { kind: "box", animalId: null, box: 2 },
    body: "Beam → flickers",
    offsetMs,
    carryForward: false,
    resolvedAt: null,
    resolvedInSessionId: null,
    ...extra,
  };
}

describe("buildSession", () => {
  it("reads the session clock, orders notes, and prints what changed", () => {
    const entry = {
      state: "ready" as const,
      error: null,
      ...indexLogbook([SESSION], {
        cohortId: "c",
        logs: [{ sessionId: "s1", operator: "CJ", summary: null, updatedAt: null }],
        notes: [
          note("late", "2026-10-02T09:50:00Z", 3_000_000, { carryForward: true }),
          note("early", "2026-10-02T09:08:00Z", 480_000),
        ],
        changes: [
          {
            runId: "r",
            sessionId: "s1",
            animalId: "a1",
            box: 1,
            task: "GRGL",
            recovered: false,
            previousRunId: "p",
            previousSessionId: "ps",
            first: false,
            taskChange: null,
            boxChange: null,
            params: [{ key: "rewardUl", from: 20, to: 25 }],
            paramsKnown: true,
            falseStart: false,
            falseStartSource: null,
          },
        ],
        health: [],
        signals: [],
      }),
    };
    const doc = buildSession(SESSION, entry, null, new Map([["a1", "remy1"]]), new Date());
    expect(doc.title).toBe("2O-Bdisc_14");
    expect(doc.elapsed).toBe("56:00");
    expect(doc.setup).toMatch(/^Set-up began/);
    expect(doc.operator).toBe("CJ");
    expect(doc.notes.map((n) => n.offset)).toEqual(["T+08:00", "T+50:00"]);
    expect(doc.notes[1]!.flag).toBe("carry forward");
    expect(doc.notes[0]!.body).toBe("Beam -> flickers");
    expect(doc.changes).toEqual([{ animal: "remy1", box: "box 1", parts: ["rewardUl 20 -> 25"] }]);
    expect(doc.changesNote).toBeNull();
    expect(doc.performance).toBeNull();
  });
});

describe("performanceOf", () => {
  const tally = (rewarded: number, administered: number) =>
    ({ rewarded, administered, pRewarded: rewarded / administered }) as TrialOutcomes;
  const run = {
    runId: "r1",
    sessionId: "s1",
    animalId: "a1",
    startedAt: "2026-10-30T11:29:26Z",
    endedAt: "2026-10-30T12:29:26Z",
    status: "ok",
    falseStart: false,
    profileHash: "h",
    outcomes: tally(10, 17),
    conditions: [
      { metricId: "p1", label: "P(right well | GR-Sandalwood)", triggerCode: 101, outcomes: tally(5, 6) },
      { metricId: "p2", label: "P(left well | GL-Orange)", triggerCode: 103, outcomes: tally(5, 11) },
    ],
    metrics: [
      { id: "p1", answerSide: "right" },
      { id: "p2", answerSide: "left" },
    ],
  } as unknown as RunSummary;
  const summary = {
    runs: [run],
    falseStarts: [],
    animals: [{ id: "a1", name: "remy1" }],
    profileGroups: [],
    minCountedTrials: 10,
  } as unknown as AnalyticsSummary;

  it("prints the log sheet's R/A and % per odor, under the well it pays at", () => {
    const performance = performanceOf(summary, "s1", new Map())!;
    expect(performance.wells).toEqual([
      { label: "Right well →", span: 1 },
      { label: "← Left well", span: 1 },
    ]);
    expect(performance.conditions).toEqual([
      { name: "GR-Sandalwood", code: "101" },
      { name: "GL-Orange", code: "103" },
    ]);
    expect(performance.rows[0]!.cells).toEqual([
      { counts: "10/17", rate: "59%", thin: false },
      { counts: "5/6", rate: "83%", thin: true },
      { counts: "5/11", rate: "45%", thin: false },
    ]);
  });
});

describe("buildSheets", () => {
  const tally = (rewarded: number, administered: number) =>
    ({ rewarded, administered, pRewarded: administered ? rewarded / administered : null }) as TrialOutcomes;
  const session = (n: number): SessionListItem => ({
    ...SESSION,
    id: `s${n}`,
    prefixName: "8O-Bdisc",
    sessionNumber: String(n),
    date: `2026-10-${String(n).padStart(2, "0")}`,
    clockStartedAt: `2026-10-${String(n).padStart(2, "0")}T09:00:00Z`,
    clockEndedAt: `2026-10-${String(n).padStart(2, "0")}T10:00:00Z`,
    ordinal: n,
  });
  const run = (
    sessionId: string,
    animalId: string,
    box: number,
    right: TrialOutcomes,
    left: TrialOutcomes,
    extra: Partial<RunSummary> = {},
  ) =>
    ({
      runId: `${sessionId}-${animalId}-${extra.startedAt ?? ""}`,
      sessionId,
      animalId,
      boxNumber: box,
      startedAt: "2026-10-01T09:00:00Z",
      endedAt: null,
      status: "ok",
      falseStart: false,
      profileHash: "h",
      outcomes: tally(right.rewarded + left.rewarded, right.administered + left.administered),
      conditions: [
        { metricId: "p1", label: "P(right well | Sandal)", triggerCode: 101, outcomes: right },
        { metricId: "p2", label: "P(left well | Orange)", triggerCode: 103, outcomes: left },
      ],
      metrics: [
        { id: "p1", answerSide: "right" },
        { id: "p2", answerSide: "left" },
      ],
      ...extra,
    }) as unknown as RunSummary;
  const entryOf = (sessions: SessionListItem[], data: Partial<Parameters<typeof indexLogbook>[1]> = {}) => ({
    state: "ready" as const,
    error: null,
    ...indexLogbook(sessions, {
      cohortId: "c",
      logs: [],
      notes: [],
      changes: [],
      health: [],
      signals: [],
      ...data,
    }),
  });
  const names = new Map([
    ["a1", "remy1"],
    ["a2", "remy2"],
    ["a10", "remy10"],
  ]);

  it("fills its day's block and a row per rat, odors and wells from the runs", () => {
    const s1 = session(1);
    const summary = {
      runs: [
        run("s1", "a10", 3, tally(9, 12), tally(4, 10)),
        run("s1", "a1", 1, tally(5, 6), tally(5, 11)),
        run("s1", "a1", 2, tally(1, 2), tally(0, 1), { startedAt: "2026-10-01T09:30:00Z" }),
      ],
      falseStarts: [run("s1", "a2", 2, tally(0, 1), tally(0, 0), { falseStart: true })],
      animals: [],
      profileGroups: [],
      minCountedTrials: 10,
    } as unknown as AnalyticsSummary;
    const entry = entryOf([s1], {
      logs: [{ sessionId: "s1", operator: "CJ", summary: "Steady → fine", updatedAt: null }],
      notes: [
        note("n1", "2026-10-01T09:08:00Z", 480_000, { sessionId: "s1", body: "Beam flickers" }),
        note("n2", "2026-10-01T09:09:00Z", 540_000, {
          sessionId: "s1",
          scope: { kind: "animal", animalId: "a10", box: null },
          body: "left bias",
        }),
      ],
      health: [
        { animalId: "a1", date: "2026-10-01", weightG: 312.4, baseline: false, recordedAt: "x" },
        { animalId: "a10", date: "2026-09-30", weightG: 300, baseline: false, recordedAt: "x" },
      ],
    });
    const [sheet, ...rest] = buildSheets("The Remys", entry, summary, names);
    expect(rest).toEqual([]);
    expect(sheet!).toMatchObject({ week: 1, span: "28 Sept – 2 Oct 2026", part: 1, parts: 1 });
    expect(sheet!.title).toBe("8O-Bdisc");
    expect(sheet!.sessions).toBe("8O-Bdisc_1");
    expect(sheet!.odors).toEqual([
      { name: "Sandal", code: "101" },
      { name: "Orange", code: "103" },
    ]);
    expect(sheet!.wells).toEqual([
      { label: "Right well ->", span: 1, side: "right" },
      { label: "<- Left well", span: 1, side: "left" },
    ]);
    expect(sheet!.rats).toEqual(["remy1", "remy2", "remy10"]);
    expect(sheet!.weighedOn).toBe("2026-10-01");
    expect(sheet!.weights).toEqual(["312.4", "", ""]);
    // 1 Oct 2026 is a Thursday: the week's other days are dated and left blank.
    expect(sheet!.blocks.map(({ tab, date, block }) => [tab, date, block?.number ?? null])).toEqual([
      ["Mon", "2026-09-28", null],
      ["Tue", "2026-09-29", null],
      ["Wed", "2026-09-30", null],
      ["Thu", "2026-10-01", "1"],
      ["Fri", "2026-10-02", null],
    ]);
    const block = sheet!.blocks[3]!.block!;
    expect(block).toMatchObject({ number: "1", date: "2026-10-01", boxes: "1–3", note: "CJ · Steady -> fine" });
    const [remy1, remy2, remy10] = block.rows;
    // Two counted runs pool their counts, and say so.
    expect(remy1).toEqual({
      total: { rewarded: "11", administered: "20", thin: false, percent: "55" },
      odors: [
        { rewarded: "6", administered: "8", thin: true },
        { rewarded: "5", administered: "12", thin: false },
      ],
      note: "2 runs pooled",
    });
    // A false start is set aside: no counts, only the note.
    expect(remy2).toEqual({ total: null, odors: [null, null], note: "false start set aside" });
    expect(remy10!.note).toBe("left bias");
    expect(remy10!.total!.percent).toBe("59");
    expect(sheet!.notes).toEqual(["Thu T+08:00 Box 2: Beam flickers"]);
    expect(sheet!.minCounted).toBe(10);
  });

  it("prints a sheet per real week, a weekend day only when something ran on it", () => {
    // Thu 1 Oct to Wed 7 Oct 2026, a session a day, the weekend included.
    const sessions = [1, 2, 3, 4, 5, 6, 7].map(session);
    const summary = {
      runs: sessions.map((s) => run(s.id, "a1", 1, tally(5, 10), tally(5, 10))),
      falseStarts: [],
      animals: [],
      profileGroups: [],
      minCountedTrials: 10,
    } as unknown as AnalyticsSummary;
    const entry = entryOf(sessions);
    const all = buildSheets("C", entry, summary, names);
    expect(SHEET.sessions(1)).toBe(5);
    expect(
      all.map((p) => [p.week, p.span, `${p.part}/${p.parts}`, p.blocks.map((b) => `${b.tab}:${b.block?.number ?? ""}`)]),
    ).toEqual([
      // A week with more blocks than a page holds runs onto a second sheet, its spare blocks blank.
      [1, "28 Sept – 2 Oct 2026", "1/2", ["Mon:", "Tue:", "Wed:", "Thu:1", "Fri:2"]],
      [1, "28 Sept – 2 Oct 2026", "2/2", ["Sat:3", "Sun:4", ":", ":", ":"]],
      [2, "5–9 Oct 2026", "1/1", ["Mon:5", "Tue:6", "Wed:7", "Thu:", "Fri:"]],
    ]);
    expect(all[2]!.sessions).toBe("8O-Bdisc_5 – 8O-Bdisc_7");
    // A session prints its own week, the same sheet as in the whole logbook.
    expect(buildSheets("C", entry, summary, names, "s6")).toEqual([all[2]]);
    expect(buildSheets("C", entry, summary, names, "s3")).toEqual(all.slice(0, 2));
  });

  it("gives a day's second session a block of its own, and skips weeks nothing ran in", () => {
    const sessions = [
      session(5),
      { ...session(6), id: "s6b", sessionNumber: "6b", date: "2026-10-06", ordinal: 7 },
      session(6),
      { ...session(20), ordinal: 20 },
    ];
    const sheets = buildSheets("C", entryOf(sessions), null, names);
    // Six blocks run onto a second sheet; the 20th is a Tuesday two weeks on:
    // week 3, with no sheet for week 2.
    expect(sheets.map((p) => `${p.week}:${p.part}/${p.parts}`)).toEqual(["1:1/2", "1:2/2", "3:1/1"]);
    expect(sheets[0]!.blocks.map((b) => `${b.tab}:${b.block?.number ?? ""}`)).toEqual([
      "Mon:5",
      "Tue 1:6",
      "Tue 2:6b",
      "Wed:",
      "Thu:",
    ]);
    expect(sheets[1]!.blocks.map((b) => b.tab)).toEqual(["Fri", "", "", "", ""]);
  });

  it("reads the weight row from any day of the week, one nothing ran on included", () => {
    const entry = entryOf([session(5)], {
      health: [{ animalId: "a2", date: "2026-10-08", weightG: 280, baseline: false, recordedAt: "x" }],
    });
    const [sheet] = buildSheets("C", entry, null, names);
    expect(sheet!.weighedOn).toBe("2026-10-08");
    expect(sheet!.weights).toEqual(["", "280.0", ""]);
  });

  it("builds a session's week: its sheet, then every session that week, oldest first", () => {
    const sessions = [session(1), session(2), session(5)];
    const week = buildWeek("C", entryOf(sessions), null, names, "s2", new Date("2026-10-09T12:00:00Z"))!;
    expect(week.monday).toBe("2026-09-28");
    expect(week.span).toBe("28 Sept – 2 Oct 2026");
    expect(week.sessions.map((s) => s.title)).toEqual(["8O-Bdisc_1", "8O-Bdisc_2"]);
    expect(week.sheets.map((p) => p.week)).toEqual([1]);
    expect(buildWeek("C", entryOf(sessions), null, names, "gone", new Date())).toBeNull();
  });

  it("drops blocks from a page before its rows get too small to write in", () => {
    expect(SHEET.sessions(6)).toBe(5);
    expect(SHEET.sessions(8)).toBe(4);
    expect(SHEET.sessions(12)).toBe(2);
    expect(SHEET.sessions(60)).toBe(1);
  });

  it("leaves ruled rows to write in when nothing was scored", () => {
    const [sheet] = buildSheets("C", entryOf([session(1)]), null, names);
    expect(sheet!.rats).toEqual(["remy1", "remy2", "remy10"]);
    expect(sheet!.odors).toEqual([]);
    expect(sheet!.wells).toBeNull();
    expect(sheet!.blocks[3]!.block!.rows[0]).toEqual({ total: null, odors: [], note: "" });
    expect(sheet!.minCounted).toBeNull();
  });

  it("drops the prefix a well's odors share, never one a well has alone", () => {
    const column = (label: string, side: "right" | "left" | null) =>
      ({ metricId: label, label: `P(x | ${label})`, triggerCode: null, side });
    expect(
      sheetOdorNames([
        column("GR-Sandalwood", "right"),
        column("GR-Pine", "right"),
        column("Odor 1", "right"),
        column("GL-Orange", "left"),
        column("GL-Lemon", "left"),
        column("Odor 9", null),
        column("Odor 10", null),
      ]),
    ).toEqual(["Sandalwood", "Pine", "Odor 1", "Orange", "Lemon", "Odor 9", "Odor 10"]);
    expect(sheetOdorNames([column("Go right", "right"), column("Go left", "left")])).toEqual([
      "Go right",
      "Go left",
    ]);
    expect(sheetOdorNames([column("Odor 1", "right"), column("Odor 2", "right")])).toEqual([
      "Odor 1",
      "Odor 2",
    ]);
  });

  it("prints boxes as ranges", () => {
    expect(boxRanges([3, 1, 2, 2, 6, 5])).toBe("1–3, 5–6");
    expect(boxRanges([4])).toBe("4");
    expect(boxRanges([])).toBe("");
  });
});

describe("forPrint", () => {
  it("keeps what the faces cover and marks what they don't", () => {
    expect(forPrint("Dvořák ΔF/F ≥ 3 ±5% 25 µl — ok… 中文🐭")).toBe(
      "Dvořák ΔF/F >= 3 ±5% 25 µl — ok… ???",
    );
  });

  it("maps glyphs the embedded fonts lack, everywhere in a model", () => {
    expect(forPrint({ a: ["Odor A → right"], b: { c: "≈ 3" }, n: 2 })).toEqual({
      a: ["Odor A -> right"],
      b: { c: "~ 3" },
      n: 2,
    });
  });
});

describe("changeParts", () => {
  it("prints changed values and counts settings only one side has", async () => {
    const { changeParts } = await import("./changes");
    const parts = changeParts({
      runId: "r", sessionId: "s", animalId: "a", box: null, task: "6-Odor", recovered: true,
      previousRunId: "p", previousSessionId: "ps", first: false,
      taskChange: { from: "4-Odor", to: "6-Odor" }, boxChange: null, paramsKnown: true,
      falseStart: false, falseStartSource: null,
      params: [
        { key: "holdMs", from: 200, to: 300 },
        { key: "odor5", from: null, to: 1 },
        { key: "odor6", from: null, to: 1 },
        { key: "a", from: 1, to: null },
        { key: "b", from: 1, to: null },
        { key: "c", from: 1, to: null },
        { key: "d", from: 1, to: null },
      ],
    }).map((p) => p.text);
    expect(parts).toEqual([
      "task 4-Odor → 6-Odor",
      "holdMs 200 → 300",
      "odor5, odor6 new, 4 settings dropped",
    ]);
  });
});
