import { describe, expect, it } from "vitest";

import type { SessionListItem } from "@/features/analytics/types";
import {
  FRONT,
  contents,
  direction,
  folios,
  monthOf,
  monthTurn,
  spreadOrder,
  turn,
  weekOf,
  weekTurn,
} from "./pages";

function session(id: string, date: string, ordinal: number, number = id): SessionListItem {
  return {
    id,
    cohortId: "c",
    prefixName: "2O-Bdisc",
    sessionNumber: number,
    date,
    startedAt: `${date}T09:00:00Z`,
    endedAt: `${date}T10:00:00Z`,
    clockStartedAt: `${date}T09:00:00Z`,
    clockEndedAt: `${date}T10:00:00Z`,
    status: "completed",
    folderPath: "/x",
    ordinal,
    rounds: [],
  };
}

// Handed over newest first, as the sidecar lists them.
const SESSIONS = [
  session("d", "2026-11-19", 4, "25"),
  session("c", "2026-11-02", 3, "24"),
  session("b", "2026-10-30", 2, "23"),
  session("a", "2026-09-15", 1, "22"),
];

describe("the notebook's pages", () => {
  const order = spreadOrder(SESSIONS);

  it("binds the front matter first, then every session oldest first", () => {
    expect(order).toEqual([FRONT, "a", "b", "c", "d"]);
  });

  it("orders by the sidecar's ordinal, never by session number", () => {
    const renumbered = [session("x", "2026-11-19", 1, "99"), session("y", "2026-11-20", 2, "1")];
    expect(spreadOrder(renumbered)).toEqual([FRONT, "x", "y"]);
  });

  it("turns a page at a time and stops at the covers", () => {
    expect(turn(order, "b", 1)).toBe("c");
    expect(turn(order, "b", -1)).toBe("a");
    expect(turn(order, "a", -1)).toBe(FRONT);
    expect(turn(order, FRONT, -1)).toBe(FRONT);
    expect(turn(order, "d", 1)).toBe("d");
    // A spread that is gone opens at the last written page.
    expect(turn(order, "tidied-away", 1)).toBe("d");
    expect(turn([], null, 1)).toBeNull();
  });

  it("knows which way a leaf turns", () => {
    expect(direction(order, "a", "d")).toBe("forward");
    expect(direction(order, "d", FRONT)).toBe("back");
  });

  it("numbers the front matter in roman and the first session from 1", () => {
    expect(folios(order, FRONT)).toEqual({ verso: "i", recto: "ii" });
    expect(folios(order, "a")).toEqual({ verso: "1", recto: "2" });
    expect(folios(order, "d")).toEqual({ verso: "7", recto: "8" });
  });
});

describe("the contents", () => {
  const months = contents(SESSIONS);

  it("files each session under its month, its week and its day, with its page", () => {
    expect(months.map((m) => m.label)).toEqual(["September 2026", "October 2026", "November 2026"]);
    expect(months[2]!.ids).toEqual(["c", "d"]);
    const lines = months[2]!.weeks.map((week) => [
      week.number,
      week.span,
      week.days.map((day) => [day.day, day.weekday, ...day.rows.map((r) => `${r.title} p${r.page}`)]),
    ]);
    // Weeks counted from the cohort's first (14 Sept); working days nothing ran on are listed empty.
    expect(lines).toEqual([
      [8, "2–6 Nov 2026", [["2", "Mon", "2O-Bdisc_24 p5"], ["3", "Tue"], ["4", "Wed"], ["5", "Thu"], ["6", "Fri"]]],
      [10, "16–20 Nov 2026", [["16", "Mon"], ["17", "Tue"], ["18", "Wed"], ["19", "Thu", "2O-Bdisc_25 p7"], ["20", "Fri"]]],
    ]);
  });

  it("files a day's sessions under one date, and a weekend day only when something ran", () => {
    const [month] = contents([
      session("x", "2026-12-05", 1, "1"),
      session("y", "2026-12-07", 2, "2"),
      session("z", "2026-12-07", 3, "3"),
    ]);
    const [weekend, next] = month!.weeks;
    expect(weekend!.days.map((d) => [d.weekday, d.rows.length])).toEqual([
      ["Tue", 0],
      ["Wed", 0],
      ["Thu", 0],
      ["Fri", 0],
      ["Sat", 1],
    ]);
    expect(next!.days[0]!.rows.map((r) => r.id)).toEqual(["y", "z"]);
  });

  it("puts a week that crosses a month end in both months, each with its own days", () => {
    const sessions = [session("n", "2026-11-30", 1), session("e", "2026-12-02", 2)];
    const [november, december] = contents(sessions);
    expect(november!.weeks[0]!.span).toBe("30 Nov – 4 Dec 2026");
    expect(november!.weeks[0]!.days.map((d) => d.day)).toEqual(["30"]);
    expect(december!.weeks[0]!.days.map((d) => [d.day, d.rows.length])).toEqual([
      ["1", 0],
      ["2", 1],
      ["3", 0],
      ["4", 0],
    ]);
    // One week to turn through, whichever month it is filed under.
    expect(weekTurn(sessions, "e", -1)).toBe(FRONT);
    expect(weekOf(contents(sessions), "e")?.number).toBe(1);
  });

  it("marks a session recovered from files", () => {
    const recovered = contents([session("adopted:2O_1_2026-01-05", "2026-01-05", 1)]);
    expect(recovered[0]!.weeks[0]!.days[0]!.rows[0]!.recovered).toBe(true);
  });

  it("jumps to the first page of the next week with sessions", () => {
    const sessions = [
      session("m", "2026-11-30", 1),
      session("w", "2026-12-02", 2),
      session("n", "2026-12-14", 3),
    ];
    expect(weekTurn(sessions, "w", 1)).toBe("n");
    expect(weekTurn(sessions, "n", -1)).toBe("m");
    expect(weekTurn(sessions, "w", -1)).toBe(FRONT);
    expect(weekTurn(sessions, "n", 1)).toBe("n");
    expect(weekTurn(sessions, FRONT, 1)).toBe("m");
    expect(weekTurn(sessions, FRONT, -1)).toBe(FRONT);
  });

  it("jumps to the first page of the next month with sessions", () => {
    expect(monthOf(months, "c")).toBe("2026-11");
    expect(monthOf(months, FRONT)).toBeNull();
    expect(monthTurn(months, "d", -1)).toBe("b");
    expect(monthTurn(months, "b", -1)).toBe("a");
    expect(monthTurn(months, "a", -1)).toBe(FRONT);
    expect(monthTurn(months, "a", 1)).toBe("b");
    expect(monthTurn(months, "d", 1)).toBe("d");
    expect(monthTurn(months, FRONT, 1)).toBe("a");
    expect(monthTurn(months, FRONT, -1)).toBe(FRONT);
  });
});
