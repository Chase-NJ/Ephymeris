import { describe, expect, it } from "vitest";

import {
  TABLE_FITS_CONDITIONS,
  TABLE_TYPE,
  conditionColumns,
  rewardedOfSampled,
  shortClock,
  tableFit,
  tableMinWidth,
  tableTemplate,
  unscoredReason,
  wellGroups,
} from "./session";
import type { AnswerSide, ProfileGroup, RunSummary, TrialOutcomes } from "./types";

/** The Log's readout at the lab machines' 1920px, the narrower of the two
 *  homes the table has (`max-w-6xl` less the rail, its gap and padding). */
const LOG_READOUT_PX = 770;

/** Analytics' session panel, measured, in a 900px window. */
const ANALYTICS_AT_900_PX = 592;

describe("session table layout", () => {
  it("fits ten conditions in the Log without scrolling", () => {
    expect(tableMinWidth(TABLE_FITS_CONDITIONS)).toBeLessThanOrEqual(LOG_READOUT_PX);
  });

  it("shrinks its type from the width it needs at full size", () => {
    const fit = tableFit(8);
    expect(fit.cells * TABLE_TYPE.base + fit.gapsPx).toBeCloseTo(tableMinWidth(8), 1);
    expect(fit.style["--cell"]).toContain(`${TABLE_TYPE.floor}px`);
  });

  it("fits an eight-odor session in Analytics at a 900px window", () => {
    const fit = tableFit(8);
    expect(fit.cells * TABLE_TYPE.floor + fit.gapsPx).toBeLessThanOrEqual(ANALYTICS_AT_900_PX);
  });

  it("has one column per condition after the animal and pooled ones", () => {
    expect(tableTemplate(3).split(" ")).toHaveLength(5);
  });

  it("shortens a clock and leaves anything else alone", () => {
    expect(shortClock("09:05:31")).toBe("09:05");
    expect(shortClock("—")).toBe("—");
  });
});

describe("why a run has no numbers", () => {
  const run = (status: RunSummary["status"], detail: string | null = null) =>
    ({ status, detail }) as RunSummary;

  it("prefers the sidecar's own detail", () => {
    expect(unscoredReason(run("unreadable", "line 4 is not a strobe"))).toBe("line 4 is not a strobe");
  });

  it("gives a scored run no reason", () => {
    expect(unscoredReason(run("ok"))).toBeNull();
  });
});

describe("the eight-odor log sheet's columns", () => {
  /** Declared as the eight-odor task declares them: right and left odors alternating. */
  const ODORS: [string, number, AnswerSide][] = [
    ["GR-Sandalwood", 101, "right"],
    ["GL-Orange", 103, "left"],
    ["GR-Vanilla", 102, "right"],
    ["GL-Patch Ouli", 104, "left"],
    ["GR-Pine Needle", 105, "right"],
    ["GL-Green Apple", 106, "left"],
    ["GR-Anise Star", 107, "right"],
    ["GL-Lemon", 108, "left"],
  ];
  const run = {
    conditions: ODORS.map(([odor, code], index) => ({
      metricId: `p_correct_${index + 1}`,
      label: `P(well | ${odor})`,
      triggerCode: code,
      outcomes: {} as TrialOutcomes,
      answerSide: null,
    })),
    metrics: ODORS.map(([, , side], index) => ({ id: `p_correct_${index + 1}`, answerSide: side })),
    profileHash: "h",
  } as unknown as RunSummary;

  it("puts the right-well odors first, then the left, each in declared order", () => {
    const columns = conditionColumns([run], []);
    expect(columns.map((c) => c.triggerCode)).toEqual([101, 102, 105, 107, 103, 104, 106, 108]);
    expect(columns.map((c) => c.side)).toEqual([...Array(4).fill("right"), ...Array(4).fill("left")]);
  });

  it("heads each well's columns once", () => {
    expect(wellGroups(conditionColumns([run], []))).toEqual([
      { side: "right", label: "Right well →", span: 4 },
      { side: "left", label: "← Left well", span: 4 },
    ]);
  });

  it("takes a run with no outcomes' wells from its profile group", () => {
    const unscored = { conditions: [], metrics: [], profileHash: "g" } as unknown as RunSummary;
    const group = {
      hash: "g",
      metrics: [
        { id: "go_l", label: "P(left well | Go left)", answerSide: "left" },
        { id: "go_r", label: "P(right well | Go right)", answerSide: "right" },
      ],
    } as ProfileGroup;
    expect(conditionColumns([unscored], [group]).map((c) => c.metricId)).toEqual(["go_r", "go_l"]);
  });

  it("draws no well row when no column knows its well", () => {
    const blind = { ...run, metrics: [] } as unknown as RunSummary;
    expect(wellGroups(conditionColumns([blind], []))).toBeNull();
  });

  it("prints R/A as rewarded over sampled", () => {
    expect(rewardedOfSampled({ rewarded: 28, administered: 40 } as TrialOutcomes)).toBe("28/40");
  });
});
