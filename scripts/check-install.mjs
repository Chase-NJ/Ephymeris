#!/usr/bin/env node
/**
 * Whether `node_modules` holds what `package-lock.json` names.
 *
 * A `git pull` that brings a new lockfile installs nothing. Until `npm ci`
 * runs, everything still starts against the old packages, and the first sign
 * is rarely "out of date": it is a type error in code that is right for the
 * new version (`electron/updater.ts` against electron-updater 6 when the
 * lockfile names 7), or no error at all and an older Electron.
 *
 * Every locked package is compared with the `package.json` installed at its
 * path. A package the lockfile marks optional may be absent, because it is
 * another platform's binary; anything else missing or at another version is
 * out of date. Exits 1 with the differences and the fix.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const SHOWN = 8;

function installedVersion(path) {
  try {
    return JSON.parse(readFileSync(join(repoRoot, path, "package.json"), "utf8")).version ?? null;
  } catch {
    return null;
  }
}

const lock = JSON.parse(readFileSync(join(repoRoot, "package-lock.json"), "utf8"));
const locked = Object.entries(lock.packages ?? {}).filter(
  ([path, entry]) => path !== "" && !entry.link && entry.version,
);

const stale = [];
for (const [path, entry] of locked) {
  const installed = installedVersion(path);
  if (installed === entry.version) continue;
  if (installed === null && (entry.optional || entry.devOptional)) continue;
  stale.push({ name: path.replace(/^node_modules\//, ""), installed, locked: entry.version });
}

if (stale.length === 0) process.exit(0);

// What `package.json` names first, since those are the ones anyone recognizes;
// then other top-level packages, then nested ones.
const manifest = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
const named = new Set(
  Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies }),
);
const rank = (name) => (named.has(name) ? 0 : name.includes("/node_modules/") ? 2 : 1);
stale.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
// Every one `package.json` names, and at least SHOWN.
const shown = stale.slice(0, Math.max(SHOWN, stale.filter((s) => named.has(s.name)).length));
const width = Math.max(...shown.map((s) => s.name.length));

console.error(
  `node_modules does not match package-lock.json (${stale.length} of ${locked.length} packages):`,
);
for (const { name, installed, locked: version } of shown) {
  const have = installed === null ? "not installed" : `${installed} installed`;
  console.error(`  ${name.padEnd(width)}  ${have}, ${version} locked`);
}
if (stale.length > shown.length) console.error(`  ...and ${stale.length - shown.length} more`);
console.error("Run `npm ci`, which rebuilds node_modules from the lockfile, then try again.");
process.exit(1);
