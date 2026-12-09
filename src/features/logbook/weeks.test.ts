import { describe, expect, it } from "vitest";

import { addDays, mondayOf, weekDays, weekNumber, weekSpan, weekday } from "./weeks";

describe("calendar weeks", () => {
  it("starts every week on its Monday, a Sunday included", () => {
    expect(mondayOf("2026-12-02")).toBe("2026-11-30");
    expect(mondayOf("2026-11-30")).toBe("2026-11-30");
    expect(mondayOf("2026-12-06")).toBe("2026-11-30");
    expect(mondayOf("2026-01-01")).toBe("2025-12-29");
    expect(mondayOf("not a date")).toBeNull();
  });

  it("lists a week's seven days and names them", () => {
    expect(weekDays("2026-11-30")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(weekDays("2026-11-30").map(weekday)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("numbers weeks on the calendar, so a week nothing ran in still counts", () => {
    expect(weekNumber("2026-09-28", "2026-09-28")).toBe(1);
    expect(weekNumber("2026-09-28", "2026-10-12")).toBe(3);
    // Across the clocks going back: still whole weeks.
    expect(weekNumber("2026-10-19", "2026-11-02")).toBe(3);
  });

  it("spans Monday to Friday, saying each month and year once", () => {
    expect(weekSpan("2026-12-07")).toBe("7–11 Dec 2026");
    expect(weekSpan("2026-11-30")).toBe("30 Nov – 4 Dec 2026");
    expect(weekSpan("2025-12-29")).toBe("29 Dec 2025 – 2 Jan 2026");
  });
});
