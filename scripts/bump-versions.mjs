import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Bumps the patch version of @apnasite-studio/* workspace packages.
 *
 *   node scripts/bump-versions.mjs                 # bump every package
 *   node scripts/bump-versions.mjs --dry-run       # print, do not write
 *   node scripts/bump-versions.mjs --changed BASE  # bump only packages touched since BASE
 *
 * `--changed` also bumps workspace dependents, so a change to commerce-core
 * republishes the add-ons that pin it through `workspace:*`.
 *
 * pnpm 9 has no `version` command (it falls through to a package script named
 * "version"), which is why this script exists.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const packagesDir = resolve(root, "packages");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const changedFlag = args.indexOf("--changed");
const base = changedFlag >= 0 ? args[changedFlag + 1] : null;

if (changedFlag >= 0 && !base) {
  console.error("bump-versions: --changed requires a git ref");
  process.exit(1);
}

// A change here affects every package's compiled output, so bump everything.
const ROOT_BUILD_FILES = new Set(["tsconfig.base.json"]);

// Root paths that ship inside a specific package.
const ROOT_FILE_OWNERS = [
  { prefix: "supabase/", dir: "commerce-core" },
  { exact: "scripts/copy-supabase.mjs", dir: "commerce-core" },
];

function bumpPatch(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) throw new Error(`unsupported semver: ${version}`);
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3]) + 1}`;
}

function changedFilesSince(ref) {
  return execFileSync("git", ["diff", "--name-only", "--no-renames", ref], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

if (!existsSync(packagesDir)) {
  console.error(`bump-versions: ${packagesDir} does not exist`);
  process.exit(1);
}

const packages = [];

for (const entry of readdirSync(packagesDir)) {
  const dir = join(packagesDir, entry);
  if (!statSync(dir).isDirectory()) continue;

  const manifestPath = join(dir, "package.json");
  if (!existsSync(manifestPath)) continue;

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.private === true) continue;
  if (typeof manifest.name !== "string" || !manifest.name.startsWith("@apnasite-studio/")) continue;
  if (typeof manifest.version !== "string") {
    throw new Error(`${manifestPath} has no version`);
  }

  packages.push({ dir: entry, manifestPath, manifest });
}

if (packages.length === 0) {
  console.log("bump-versions: no publishable @apnasite-studio packages found");
  process.exit(0);
}

/**
 * `null` means "every package". A Set means only those directory names.
 */
let selected = null;

if (base) {
  if (/^0+$/.test(base)) {
    console.warn("bump-versions: no previous commit (new branch); bumping every package");
  } else {
    let files;
    try {
      files = changedFilesSince(base);
    } catch (cause) {
      console.warn(
        `bump-versions: cannot diff against ${base} (${cause instanceof Error ? cause.message : cause}); bumping every package`,
      );
    }

    if (files) {
      selected = new Set();

      for (const file of files) {
        const match = /^packages\/([^/]+)\//.exec(file);
        if (match) selected.add(match[1]);

        for (const owner of ROOT_FILE_OWNERS) {
          if (
            (owner.exact && file === owner.exact) ||
            (owner.prefix && (file === owner.prefix || file.startsWith(owner.prefix)))
          ) {
            selected.add(owner.dir);
          }
        }
      }

      if (files.some((file) => ROOT_BUILD_FILES.has(file))) {
        selected = null;
      }

      if (selected && selected.size === 0) {
        console.log("bump-versions: no package changes; nothing to bump");
        process.exit(0);
      }

      // A changed dependency needs its dependents republished so their
      // workspace:* range resolves to the new version.
      if (selected) {
        const byName = new Map(packages.map((pkg) => [pkg.manifest.name, pkg.dir]));
        let expanded = true;
        while (expanded) {
          expanded = false;
          for (const pkg of packages) {
            if (selected.has(pkg.dir)) continue;

            const dependencies = {
              ...pkg.manifest.dependencies,
              ...pkg.manifest.peerDependencies,
            };

            const dependsOnChanged = Object.keys(dependencies).some((name) => {
              const dir = byName.get(name);
              return dir != null && selected.has(dir);
            });

            if (dependsOnChanged) {
              selected.add(pkg.dir);
              expanded = true;
            }
          }
        }
      }
    }
  }
}

const bumped = [];

for (const pkg of packages) {
  if (selected && !selected.has(pkg.dir)) continue;

  const next = bumpPatch(pkg.manifest.version);
  bumped.push({ name: pkg.manifest.name, from: pkg.manifest.version, to: next });

  if (!dryRun) {
    pkg.manifest.version = next;
    writeFileSync(pkg.manifestPath, `${JSON.stringify(pkg.manifest, null, 2)}\n`, "utf8");
  }
}

if (bumped.length === 0) {
  console.log("bump-versions: nothing to bump");
  process.exit(0);
}

if (selected) {
  console.log(`bump-versions: changed packages -> ${[...selected].sort().join(", ")}`);
}

for (const pkg of bumped) {
  console.log(`${dryRun ? "[dry-run] " : ""}${pkg.name}: ${pkg.from} -> ${pkg.to}`);
}
