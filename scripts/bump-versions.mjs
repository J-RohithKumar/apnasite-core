import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Bumps the patch version of every non-private @apnasite/* workspace package.
 *
 * `pnpm version` does not exist in pnpm 9 (it falls through to a package
 * script named "version"), so CI uses this script instead.
 *
 * Usage:
 *   node scripts/bump-versions.mjs
 *   node scripts/bump-versions.mjs --dry-run
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const packagesDir = resolve(root, "packages");
const dryRun = process.argv.includes("--dry-run");

function bumpPatch(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) throw new Error(`unsupported semver: ${version}`);
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3]) + 1}`;
}

if (!existsSync(packagesDir)) {
  console.error(`bump-versions: ${packagesDir} does not exist`);
  process.exit(1);
}

const bumped = [];

for (const entry of readdirSync(packagesDir)) {
  const dir = join(packagesDir, entry);
  if (!statSync(dir).isDirectory()) continue;

  const manifestPath = join(dir, "package.json");
  if (!existsSync(manifestPath)) continue;

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.private === true) continue;
  if (typeof manifest.name !== "string" || !manifest.name.startsWith("@apnasite/")) continue;
  if (typeof manifest.version !== "string") {
    throw new Error(`${manifestPath} has no version`);
  }

  const next = bumpPatch(manifest.version);
  bumped.push({ name: manifest.name, from: manifest.version, to: next });

  if (!dryRun) {
    manifest.version = next;
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }
}

if (bumped.length === 0) {
  console.log("bump-versions: no publishable @apnasite packages found");
  process.exit(0);
}

for (const pkg of bumped) {
  console.log(`${dryRun ? "[dry-run] " : ""}${pkg.name}: ${pkg.from} -> ${pkg.to}`);
}
