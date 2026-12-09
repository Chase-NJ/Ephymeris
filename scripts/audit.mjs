#!/usr/bin/env node
/**
 * `npm audit`, held to a written list instead of to `npm audit fix`.
 *
 * Fails when:
 *   - anything that ships (`dependencies`, i.e. `npm audit --omit=dev`) has an advisory; no exceptions
 *   - a devDependency has an advisory that scripts/audit-allowed.json does not name
 *   - an allowed entry's review date has passed
 *   - an allowed advisory is no longer reported, so the entry would outlive its reason
 *
 * Reads only package-lock.json and the registry's advisory database: no install needed.
 * docs/DEVELOPING.md#npm-advisories says when to add an entry and when to fix instead.
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const allowedPath = join(repoRoot, "scripts", "audit-allowed.json");

/** Every advisory `npm audit` reports, as { id, name, severity, title, url }. */
function audit(extraArgs) {
  // Under `npm run`, npm_execpath is npm's own CLI script: run it through Node, for the
  // same reason check.mjs avoids `npx` (Windows refuses to spawn a `.cmd` without a shell).
  const [cmd, pre, shell] = process.env.npm_execpath
    ? [process.execPath, [process.env.npm_execpath], false]
    : ["npm", [], process.platform === "win32"];
  const result = spawnSync(cmd, [...pre, "audit", "--json", ...extraArgs], {
    cwd: repoRoot,
    encoding: "utf8",
    shell,
    maxBuffer: 64 * 1024 * 1024,
  });
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    console.error(`npm audit gave no report (exit ${result.status}):\n${result.stderr}`);
    process.exit(2);
  }
  if (report.error) {
    console.error(`npm audit failed: ${report.error.summary ?? JSON.stringify(report.error)}`);
    process.exit(2);
  }
  const found = new Map();
  for (const vuln of Object.values(report.vulnerabilities ?? {})) {
    for (const via of vuln.via) {
      if (typeof via !== "object") continue; // a package name: the advisory is reported under that package
      const id = via.url.split("/").pop();
      found.set(`${via.name} ${id}`, { id, name: via.name, severity: via.severity, title: via.title, url: via.url });
    }
  }
  return [...found.values()];
}

const { allowed } = JSON.parse(readFileSync(allowedPath, "utf8"));
const today = new Date().toISOString().slice(0, 10);
const problems = [];

for (const a of audit(["--omit=dev"])) {
  problems.push(`SHIPPED  ${a.name}: ${a.severity} ${a.id} ${a.title}\n         ${a.url}`);
}

const reported = audit([]);
const allowedIds = new Map(allowed.flatMap((e) => e.advisories.map((id) => [`${e.package} ${id}`, e])));

for (const a of reported) {
  if (!allowedIds.has(`${a.name} ${a.id}`)) {
    problems.push(`NEW      ${a.name}: ${a.severity} ${a.id} ${a.title}\n         ${a.url}`);
  }
}

const reportedKeys = new Set(reported.map((a) => `${a.name} ${a.id}`));
for (const entry of allowed) {
  if (entry.review_by < today) {
    problems.push(`EXPIRED  ${entry.package}: review date ${entry.review_by} has passed`);
  }
  for (const id of entry.advisories) {
    if (!reportedKeys.has(`${entry.package} ${id}`)) {
      problems.push(`FIXED    ${entry.package}: ${id} is no longer reported; delete it from audit-allowed.json`);
    }
  }
}

const allowedCount = reported.length - problems.filter((p) => p.startsWith("NEW")).length;
if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s); ${allowedCount} advisory(ies) allowed by scripts/audit-allowed.json`);
  process.exit(1);
}
console.log(`npm audit: nothing shipped is affected; ${allowedCount} build-tool advisory(ies) allowed by scripts/audit-allowed.json`);
