/**
 * The notebook's pages, in order (`USER-GUIDE.md#keeping-the-log`). Pure.
 *
 * A cohort's Logbook is a bound notebook: one spread (a left and a right
 * page) per session, **oldest first**, so turning forward moves forward in
 * time and the newest session is the last written page. Ahead of them sits
 * the front matter, one spread holding the title page and the contents, which
 * file every session by month, week (Monday to Friday) and day.
 *
 * Order is the sidecar's chronological `ordinal`, never the session number
 * and never the date as a string (`DATA.md#session-order`).
 */

import type { SessionListItem } from "@/features/analytics/types";
import { WORKDAYS, mondayOf, weekDays, weekNumber, weekSpan, weekday } from "./weeks";

/** The front-matter spread's id: no session has it. */
export const FRONT = "front";

/** Oldest first — the order the pages are bound in. */
export function oldestFirst(sessions: readonly SessionListItem[]): SessionListItem[] {
  return [...sessions].sort((a, b) => a.ordinal - b.ordinal);
}

/** Every spread's id, front matter first. */
export function spreadOrder(sessions: readonly SessionListItem[]): string[] {
  return [FRONT, ...oldestFirst(sessions).map((s) => s.id)];
}

/** `delta` spreads on from `current`, stopping at the covers. Null for an empty book. */
export function turn(order: readonly string[], current: string | null, delta: number): string | null {
  if (order.length === 0) return null;
  const index = current === null ? -1 : order.indexOf(current);
  if (index === -1) return order[order.length - 1] ?? null;
  return order[Math.min(order.length - 1, Math.max(0, index + delta))] ?? null;
}

/** Which way the pages turn to get from one spread to another. */
export function direction(order: readonly string[], from: string, to: string): "forward" | "back" {
  return order.indexOf(to) >= order.indexOf(from) ? "forward" : "back";
}

/**
 * The folios printed on a spread. Front matter is numbered in roman, as a
 * book's is; the first session opens on page 1.
 */
export function folios(order: readonly string[], id: string): { verso: string; recto: string } {
  if (id === FRONT) return { verso: "i", recto: "ii" };
  const index = Math.max(0, order.indexOf(id) - 1);
  return { verso: String(index * 2 + 1), recto: String(index * 2 + 2) };
}

export interface ContentsRow {
  id: string;
  /** `2O-Bdisc_25`. */
  title: string;
  /** The folio of the session's left page. */
  page: string;
  status: SessionListItem["status"];
  /** Read from files this database never recorded (`DATA.md#orphan-adoption`). */
  recovered: boolean;
}

export interface ContentsDay {
  /** `YYYY-MM-DD`, or "" for sessions with no readable date. */
  date: string;
  /** `19`. */
  day: string;
  /** `Thu`. */
  weekday: string;
  /** The day's sessions in page order; none for a working day nothing ran on, shown as a gap. */
  rows: ContentsRow[];
}

export interface ContentsWeek {
  /** The Monday that starts it (`YYYY-MM-DD`), or `undated`. */
  key: string;
  /** Counted from the cohort's first week (`weekNumber`); null when undated. */
  number: number | null;
  /** `30 Nov – 4 Dec 2026`: Monday to Friday. */
  span: string;
  days: ContentsDay[];
}

export interface ContentsMonth {
  /** `YYYY-MM`. */
  key: string;
  /** `November 2026`. */
  label: string;
  /** `Nov`, for the tab on the book's edge. */
  short: string;
  year: number;
  /** Its weeks, each holding only this month's days: a week that crosses a month end is in both. */
  weeks: ContentsWeek[];
  /** Its sessions' ids, in page order. */
  ids: string[];
}

function utcDay(isoDate: string): Date | null {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

function weekKey(session: SessionListItem): string {
  return mondayOf(session.date) ?? "undated";
}

/** The Monday of the cohort's first dated session, from which weeks are numbered. */
export function firstMonday(sessions: readonly SessionListItem[]): string | null {
  for (const session of oldestFirst(sessions)) {
    const monday = mondayOf(session.date);
    if (monday) return monday;
  }
  return null;
}

/**
 * The contents: every session under its month, its week and its day, in page
 * order. A working day of a week with sessions that had none is listed empty,
 * so a week reads as the five days it was, as the printed sheet does.
 */
export function contents(sessions: readonly SessionListItem[]): ContentsMonth[] {
  const order = spreadOrder(sessions);
  const first = firstMonday(sessions);
  const months: ContentsMonth[] = [];
  for (const session of oldestFirst(sessions)) {
    const when = utcDay(session.date);
    const key = when ? session.date.slice(0, 7) : "undated";
    let month = months[months.length - 1];
    if (!month || month.key !== key) {
      month = {
        key,
        label: when
          ? when.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
          : "Undated",
        short: when ? when.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) : "—",
        year: when ? when.getUTCFullYear() : 0,
        weeks: [],
        ids: [],
      };
      months.push(month);
    }
    const monday = weekKey(session);
    let week = month.weeks[month.weeks.length - 1];
    if (!week || week.key !== monday) {
      week = {
        key: monday,
        number: monday === "undated" || first === null ? null : weekNumber(first, monday),
        span: monday === "undated" ? "Undated" : weekSpan(monday),
        days: [],
      };
      month.weeks.push(week);
    }
    const date = when ? session.date : "";
    let day = week.days.find((d) => d.date === date);
    if (!day) {
      day = { date, day: when ? String(when.getUTCDate()) : "—", weekday: weekday(session.date), rows: [] };
      week.days.push(day);
    }
    day.rows.push({
      id: session.id,
      title: `${session.prefixName}_${session.sessionNumber}`,
      page: folios(order, session.id).verso,
      status: session.status,
      recovered: session.id.startsWith("adopted:"),
    });
    month.ids.push(session.id);
  }
  for (const month of months) for (const week of month.weeks) fillGaps(month.key, week);
  return months;
}

/** Add this month's working days of `week` that nothing ran on, and put its days in calendar order. */
function fillGaps(monthKey: string, week: ContentsWeek): void {
  if (week.key === "undated") return;
  for (const date of weekDays(week.key).slice(0, WORKDAYS)) {
    if (!date.startsWith(monthKey) || week.days.some((d) => d.date === date)) continue;
    week.days.push({ date, day: String(Number(date.slice(8))), weekday: weekday(date), rows: [] });
  }
  week.days.sort((a, b) => a.date.localeCompare(b.date));
}

/** The month a spread falls in; null for the front matter. */
export function monthOf(months: readonly ContentsMonth[], id: string | null): string | null {
  if (id === null) return null;
  return months.find((month) => month.ids.includes(id))?.key ?? null;
}

/** The week a spread falls in; null for the front matter. */
export function weekOf(months: readonly ContentsMonth[], id: string | null): ContentsWeek | null {
  if (id === null) return null;
  for (const month of months) {
    for (const week of month.weeks) {
      if (week.days.some((day) => day.rows.some((row) => row.id === id))) return week;
    }
  }
  return null;
}

/**
 * The first page of the month before (`-1`) or after (`+1`) the current
 * spread's. From the front matter, forward is the first month; stepping past
 * either end stays put.
 */
export function monthTurn(
  months: readonly ContentsMonth[],
  current: string | null,
  delta: -1 | 1,
): string | null {
  if (months.length === 0) return current;
  const here = monthOf(months, current);
  if (here === null) return delta === 1 ? (months[0]?.ids[0] ?? current) : current;
  const index = months.findIndex((month) => month.key === here);
  const target = months[index + delta];
  if (!target) return delta === -1 && index === 0 ? FRONT : current;
  return target.ids[0] ?? current;
}

/**
 * The first page of the week before (`-1`) or after (`+1`) the current
 * spread's, as `monthTurn` does for months. A week that crosses a month end is
 * one week here.
 */
export function weekTurn(
  sessions: readonly SessionListItem[],
  current: string | null,
  delta: -1 | 1,
): string | null {
  const starts: string[] = [];
  const weekById = new Map<string, number>();
  let last: string | null = null;
  for (const session of oldestFirst(sessions)) {
    const key = weekKey(session);
    if (key !== last) starts.push(session.id);
    last = key;
    weekById.set(session.id, starts.length - 1);
  }
  if (starts.length === 0) return current;
  const here = current === null ? undefined : weekById.get(current);
  if (here === undefined) return delta === 1 ? (starts[0] ?? current) : current;
  const target = starts[here + delta];
  if (!target) return delta === -1 && here === 0 ? FRONT : current;
  return target;
}
