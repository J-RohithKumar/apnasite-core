import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Ships the root `supabase/` migrations inside @apnasite-studio/commerce-core.
 * npm/pnpm only pack files below the package directory, so the SQL has to be
 * copied in at pack time rather than referenced with a `../` path.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const source = resolve(root, "supabase");
const target = resolve(root, "packages/commerce-core/supabase");

if (!existsSync(source)) {
  console.error(`copy-supabase: ${source} does not exist`);
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });

console.log(`copy-supabase: copied ${source} -> ${target}`);
