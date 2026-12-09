import { describe, expect, it } from "vitest";

import {
  parseSetupFile,
  planFromSetupFile,
  setupFileFolders,
  setupMappings,
  type SetupFile,
  type SetupRun,
} from "./setupFile";
import type { TaskProfile } from "./types";

function profile(taskName: string, defaults: Record<string, unknown>): TaskProfile {
  return {
    taskName,
    kind: "behavior",
    config: Object.entries(defaults).map(([metadataKey, value]) => ({
      metadataKey,
      wireKey: metadataKey.toUpperCase(),
      label: metadataKey,
      type: typeof value === "boolean" ? "bool" : "int",
      default: value,
    })),
    strobes: {},
    liveMetrics: [],
    controls: [],
    legacyNames: [],
  } as TaskProfile;
}

const EZ = "/lib/GRGL_EZ";
const HARD = "/lib/GRGL_HARD";
const profiles = {
  [EZ]: profile("GRGL 8-Odor EZ", { num_trials: 1000, error_delay: 20000, correction_right: 0 }),
  [HARD]: profile("GRGL 8-Odor HARD", { num_trials: 1000, error_delay: 20000, correction_right: 0, lights: true }),
  "/lib/Bare": null,
};
const animals = [1, 2, 3, 4].map((n) => ({ id: `id${n}`, name: `remy${n}` }));
const expected = { cohortName: "The Remy's", today: "2026-12-09", prefixName: "8O-Bdisc", sessionNumber: "33" };

function run(animal: string, box: number, round: number, task: string, params = {}, changes: unknown[] = []): SetupRun {
  return { animal, box, round, task, params, changes: changes as SetupRun["changes"] };
}

function file(runs: SetupRun[], over: Partial<SetupFile> = {}): SetupFile {
  return {
    cohort: "The Remy's",
    prefix: "8O-Bdisc",
    sessionNumber: "33",
    date: "2026-12-09",
    source: "digest",
    runs,
    ...over,
  };
}

function plan(setup: SetupFile, ran: string[] = [], taskDefaults = {}) {
  return planFromSetupFile(setup, animals, profiles, taskDefaults, new Set(ran), expected);
}

const problems = (p: ReturnType<typeof plan>) => p.messages.filter((m) => m.level === "problem").map((m) => m.text);

describe("parseSetupFile", () => {
  const text = (over: object) =>
    JSON.stringify({ format: "ephymeris-setup", version: 1, cohort: "C", session_number: "33", runs: [], ...over });

  it("reads the documented shape", () => {
    const parsed = parseSetupFile(
      text({
        runs: [
          {
            animal: "remy4",
            box: 2,
            round: 3,
            task: "GRGL 8-Odor HARD",
            params: { num_trials: 1000 },
            changes: [{ key: "box", from: 1, to: 2, why: "back to Box 2" }],
          },
        ],
      }),
    );
    expect(parsed.ok && parsed.file.sessionNumber).toBe("33");
    expect(parsed.ok && parsed.file.runs[0]?.changes[0]?.why).toBe("back to Box 2");
  });

  it.each([
    ["not json", "{"],
    ["another format", text({ format: "something-else" })],
    ["another version", text({ version: 2 })],
    ["no runs", text({ runs: undefined })],
    ["a run with no params", text({ runs: [{ animal: "a", box: 1, round: 1, task: "T" }] })],
  ])("refuses %s", (_name, body) => {
    expect(parseSetupFile(body).ok).toBe(false);
  });
});

describe("planFromSetupFile", () => {
  it("keeps only the declared values that differ from the box's own start", () => {
    const p = plan(
      file([run("remy3", 3, 1, "GRGL 8-Odor HARD", { num_trials: 1000, correction_right: 5, pool_weight_6: 3 })]),
    );
    expect(setupMappings(p)).toEqual([
      { box: 3, animalId: "id3", sketchPath: HARD, overrides: { correction_right: 5 } },
    ]);
    expect(p.rows[0]?.overrideCount).toBe(1);
    expect(p.messages).toContainEqual({
      level: "note",
      text: "GRGL 8-Odor HARD does not declare, so ignored: pool_weight_6.",
    });
    expect(problems(p)).toEqual([]);
  });

  it("measures against the rig default, not the profile's", () => {
    const taskDefaults = { GRGL_HARD: { error_delay: 30000 } };
    const p = plan(
      file([run("remy1", 1, 1, "GRGL 8-Odor HARD", { error_delay: 30000, num_trials: 1000 })]),
      [],
      taskDefaults,
    );
    expect(p.rows[0]?.mapping.overrides).toEqual({});
    const back = plan(file([run("remy1", 1, 1, "GRGL 8-Odor HARD", { error_delay: 20000 })]), [], taskDefaults);
    expect(back.rows[0]?.mapping.overrides).toEqual({ error_delay: 20000 });
  });

  it("reads a bool written as 0 or 1 and leaves a mistyped value out", () => {
    const p = plan(file([run("remy1", 1, 1, "GRGL 8-Odor HARD", { lights: 0, num_trials: "many" })]));
    expect(p.rows[0]?.mapping.overrides).toEqual({ lights: false });
    expect(problems(p)).toEqual(["remy1: not a value its field takes, so left at the default: num_trials."]);
  });

  it("leaves a number outside the field's min and max at the default and says the bounds", () => {
    const bounded = {
      ...profiles,
      [HARD]: {
        ...profiles[HARD]!,
        config: profiles[HARD]!.config.map((f) =>
          f.metadataKey === "correction_right" ? { ...f, min: 0, max: 10 } : f,
        ),
      },
    };
    const planWith = (value: number) =>
      planFromSetupFile(
        file([run("remy1", 1, 1, "GRGL 8-Odor HARD", { correction_right: value })]),
        animals,
        bounded,
        {},
        new Set(),
        expected,
      );
    for (const [value, bound] of [
      [50, "above its maximum 10"],
      [-1, "below its minimum 0"],
    ] as const) {
      const p = planWith(value);
      expect(p.rows[0]?.mapping.overrides).toEqual({});
      expect(problems(p)).toEqual([
        `remy1: beyond its field's range, so left at the default: correction_right ${value} is ${bound}.`,
      ]);
    }
    expect(planWith(10).rows[0]?.mapping.overrides).toEqual({ correction_right: 10 });
  });

  it("loads the lowest round with an animal still to run", () => {
    const setup = file([
      run("remy1", 1, 1, "GRGL 8-Odor EZ"),
      run("remy2", 2, 1, "GRGL 8-Odor EZ"),
      run("remy4", 2, 3, "GRGL 8-Odor HARD"),
    ]);
    const first = plan(setup, ["id1"]);
    expect(first.round).toBe(1);
    expect(first.rows.map((r) => r.animal)).toEqual(["remy2"]);
    expect(first.messages).toContainEqual({ level: "note", text: "Round 3 waits: remy4." });

    const second = plan(setup, ["id1", "id2"]);
    expect(second.round).toBe(3);
    expect(second.rows.map((r) => [r.mapping.box, r.animal])).toEqual([[2, "remy4"]]);

    const done = plan(setup, ["id1", "id2", "id4"]);
    expect(done.round).toBeNull();
    expect(done.rows).toEqual([]);
  });

  it("leaves out a row it cannot place and says why", () => {
    const p = plan(
      file([
        run("remy1", 1, 1, "No Such Task"),
        run("ghost", 2, 1, "GRGL 8-Odor EZ"),
        run("remy2", 9, 1, "GRGL 8-Odor EZ"),
        run("remy3", 4, 1, "GRGL 8-Odor EZ"),
        run("remy4", 4, 1, "GRGL 8-Odor EZ"),
      ]),
    );
    expect(p.rows).toEqual([]);
    expect(problems(p)).toEqual([
      "ghost is not on this cohort's roster: left out.",
      'remy1 (box 1): no task is named "No Such Task": left out.',
      "remy2 (box 9): there is no box 9: left out.",
      "remy3 (box 4): another animal is on box 4 too: left out.",
      "remy4 (box 4): another animal is on box 4 too: left out.",
    ]);
  });

  it("leaves out a task name two sketches share", () => {
    const twins = { ...profiles, "/lib/Copy": profiles[EZ] };
    const p = planFromSetupFile(
      file([run("remy1", 1, 1, "GRGL 8-Odor EZ")]),
      animals,
      twins,
      {},
      new Set(),
      expected,
    );
    expect(p.rows).toEqual([]);
    expect(problems(p)).toEqual(['remy1 (box 1): 2 tasks are named "GRGL 8-Odor EZ": left out.']);
  });

  it("warns about another cohort, date, prefix or session, and loads anyway", () => {
    const p = plan(
      file([run("remy1", 1, 1, "GRGL 8-Odor EZ")], {
        cohort: "Others",
        date: "2026-12-08",
        prefix: "2O",
        sessionNumber: "32",
      }),
    );
    expect(p.rows).toHaveLength(1);
    expect(problems(p)).toHaveLength(4);
  });

  it("shows the file's changes as lines", () => {
    const p = plan(
      file([
        run("remy4", 2, 1, "GRGL 8-Odor HARD", {}, [{ key: "box", from: 1, to: 2, why: "back to Box 2" }]),
      ]),
    );
    expect(p.rows[0]?.changes).toEqual(["box: 1 → 2 (back to Box 2)"]);
  });
});

describe("setupFileFolders", () => {
  it("offers the proposals folder first, in the data folder's own separator", () => {
    expect(setupFileFolders("/data/Remys/")).toEqual(["/data/Remys/_claude_daily_plan/proposed", "/data/Remys/"]);
    expect(setupFileFolders("D:\\Behavior\\Remys")).toEqual([
      "D:\\Behavior\\Remys\\_claude_daily_plan\\proposed",
      "D:\\Behavior\\Remys",
    ]);
  });
});
