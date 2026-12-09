/**
 * Calendar weeks, Monday first (`DATA.md#the-log-sheet`). Pure.
 *
 * A printed log sheet is one real week, Monday to Friday, and the notebook's
 * contents file each day under its week, so both group days by the Monday that
 * starts their week. Dates are sessions' calendar days (`YYYY-MM-DD`), read
 * with no zone, as `clock.ts` reads them.
 */

const DAY_MS = 86_400_000;

function utcDay(isoDate: string): Date | null {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

function isoDay(when: Date): string {
  return when.toISOString().slice(0, 10);
}

/** The Monday that starts `isoDate`'s week; null for a date that cannot be read. */
export function mondayOf(isoDate: string): string | null {
  const when = utcDay(isoDate);
  if (!when) return null;
  const sinceMonday = (when.getUTCDay() + 6) % 7;
  return isoDay(new Date(when.getTime() - sinceMonday * DAY_MS));
}

/** `isoDate` moved on by `days` (back, when negative). */
export function addDays(isoDate: string, days: number): string {
  const when = utcDay(isoDate);
  return when ? isoDay(new Date(when.getTime() + days * DAY_MS)) : isoDate;
}

/** The seven days of the week that `monday` starts, Monday first. */
export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Monday to Friday are the working week; a weekend day is shown only when something ran on it. */
export const WORKDAYS = 5;

/**
 * Which week of the cohort `monday` starts, counting the week of its first
 * session as 1. Counted on the calendar, so a week with nothing run in it
 * still uses its number and a printed week never changes number.
 */
export function weekNumber(firstMonday: string, monday: string): number {
  const first = utcDay(firstMonday);
  const here = utcDay(monday);
  if (!first || !here) return 1;
  return Math.round((here.getTime() - first.getTime()) / (7 * DAY_MS)) + 1;
}

/** `Mon`, from an ISO date. */
export function weekday(isoDate: string): string {
  const when = utcDay(isoDate);
  return when ? when.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }) : "";
}

/**
 * The working week `monday` starts, Monday to Friday: `30 Nov – 4 Dec 2026`,
 * `7–11 Dec 2026`, `29 Dec 2025 – 2 Jan 2026`.
 */
export function weekSpan(monday: string): string {
  const start = utcDay(monday);
  const end = utcDay(addDays(monday, WORKDAYS - 1));
  if (!start || !end) return monday;
  const part = (when: Date, options: Intl.DateTimeFormatOptions) =>
    when.toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
  const tail = part(end, { day: "numeric", month: "short", year: "numeric" });
  if (start.getUTCFullYear() !== end.getUTCFullYear()) {
    return `${part(start, { day: "numeric", month: "short", year: "numeric" })} – ${tail}`;
  }
  if (start.getUTCMonth() !== end.getUTCMonth()) {
    return `${part(start, { day: "numeric", month: "short" })} – ${tail}`;
  }
  return `${start.getUTCDate()}–${tail}`;
}
