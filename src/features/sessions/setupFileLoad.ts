/**
 * Picking and reading a setup file (`TASKS.md#loading-a-setup-file`): the side
 * effects around the pure `setupFile.ts`. The shell shows the picker and reads
 * the picked file; every offered sketch's profile is read so a task can be
 * found by its `taskName`.
 */

import type { Cohort } from "@/features/cohorts/types";
import { shell } from "@/lib/shell";
import type { SidecarPort } from "@/lib/ws/port";

import { getTaskProfile } from "./commands";
import type { TaskDefaults } from "./placementWalk";
import { parseSetupFile, planFromSetupFile, setupFileFolders, type SetupPlan } from "./setupFile";
import { localToday, type Session, type TaskProfile } from "./types";

export interface LoadedSetupFile {
  /** The picked file's path, for the review's heading. */
  path: string;
  plan: SetupPlan;
}

/** The plan for the file the operator picks, or null when they cancel. Throws what the review cannot show. */
export async function loadSetupFile(
  client: SidecarPort,
  facts: {
    cohort: Pick<Cohort, "name" | "dataFolder" | "animals">;
    session: Pick<Session, "prefixName" | "sessionNumber"> | null;
    sketchPaths: readonly string[];
    taskDefaults: TaskDefaults;
    ranAnimalIds: ReadonlySet<string>;
  },
): Promise<LoadedSetupFile | null> {
  const opened = await shell.dialog.openTextFile({
    title: "Load setup file",
    filters: [{ name: "Setup file", extensions: ["json"] }],
    startIn: setupFileFolders(facts.cohort.dataFolder),
  });
  if (opened === null) return null;
  const parsed = parseSetupFile(opened.text);
  if (!parsed.ok) throw new Error(parsed.reason);
  const profiles: Record<string, TaskProfile | null> = Object.fromEntries(
    await Promise.all(
      facts.sketchPaths.map(async (path) => [path, await getTaskProfile(client, path).catch(() => null)] as const),
    ),
  );
  return {
    path: opened.path,
    plan: planFromSetupFile(parsed.file, facts.cohort.animals, profiles, facts.taskDefaults, facts.ranAnimalIds, {
      cohortName: facts.cohort.name,
      today: localToday(),
      ...(facts.session
        ? { prefixName: facts.session.prefixName, sessionNumber: facts.session.sessionNumber }
        : {}),
    }),
  };
}
