import { FileDown } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/common/controls";
import { useAnalyticsStore } from "@/features/analytics/context";
import { SAVE_STEPS, trackExport } from "@/lib/exports/jobs";
import type { SessionListItem } from "@/features/analytics/types";
import { buildCohort, buildWeek } from "./document";
import { mondayOf } from "./weeks";
import type { LogbookEntry } from "./store";
import { useSidecar } from "@/lib/ws/context";

/**
 * Save the log as a PDF (`USER-GUIDE.md#saving-the-log-as-a-pdf`): the week
 * the session on screen ran in, Monday to Friday, or the cohort's whole
 * logbook, each opening with the filled-in log sheet, a sheet per week. The performance table
 * needs the Analytics summary, so it is fetched first — usually already
 * cached, because the Log has been showing it. Progress, the saved file and
 * any failure are on the export card (`ARCHITECTURE.md#export-progress`).
 */
const READING = "Reading sessions";
const LOADING = "Loading the PDF engine";

export function LogExport({
  cohortId,
  cohortName,
  entry,
  session,
  names,
}: {
  cohortId: string;
  cohortName: string;
  entry: LogbookEntry;
  session: SessionListItem | null;
  names: Map<string, string>;
}) {
  const { client } = useSidecar();
  const analytics = useAnalyticsStore();
  const [busy, setBusy] = useState<"week" | "cohort" | null>(null);

  async function run(kind: "week" | "cohort") {
    setBusy(kind);
    const monday = session ? mondayOf(session.date) : null;
    const sessions =
      kind === "week"
        ? monday
          ? entry.sessions.filter((s) => mondayOf(s.date) === monday).length
          : 1
        : entry.sessions.length;
    const laying = `Laying out ${sessions} session${sessions === 1 ? "" : "s"}`;
    try {
      await trackExport(
        kind === "week" ? "Week PDF" : "Logbook PDF",
        "pdf",
        [READING, LOADING, laying, ...SAVE_STEPS],
        async (tracker) => {
          await analytics.load(client, cohortId).catch(() => undefined);
          const summary = analytics.getSummary(cohortId);
          const now = new Date();
          const exportedAt = now.toLocaleString("en-GB", { hour12: false });
          tracker.step(LOADING);
          const pdf = await import("./pdf/export");
          tracker.step(laying);
          if (kind === "cohort") {
            return pdf.exportCohortPdf(buildCohort(cohortName, entry, summary, names, now), tracker);
          }
          const week = session && buildWeek(cohortName, entry, summary, names, session.id, now);
          if (!week) throw new Error("The open session is no longer in this notebook.");
          return pdf.exportWeekPdf(week, cohortName, exportedAt, tracker);
        },
      );
    } catch {
      // On the card already.
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          disabled={busy !== null || !session}
          onClick={() => void run("week")}
          title="Save the open session's week, Monday to Friday, as a PDF: its log sheet, then each session's full log"
        >
          <FileDown size={13} strokeWidth={1.75} />
          Week PDF
        </Button>
        <Button
          variant="outline"
          disabled={busy !== null || entry.sessions.length === 0}
          onClick={() => void run("cohort")}
          title="Save every session's log for this cohort as one PDF"
        >
          <FileDown size={13} strokeWidth={1.75} />
          Logbook PDF
        </Button>
      </div>
    </div>
  );
}
