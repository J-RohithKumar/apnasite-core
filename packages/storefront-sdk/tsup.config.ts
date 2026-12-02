import { defineConfig } from "tsup";

const external = [
  "react",
  "server-only",
  "@supabase/supabase-js",
  "@apnasite/commerce-core",
  "@apnasite/commerce-core/shared",
  "@apnasite/commerce-core/plugins",
  "@apnasite/commerce-core/server",
  "@apnasite/commerce-core/client",
];

const base = {
  format: ["esm"],
  target: "es2022",
  external,
  splitting: false,
  sourcemap: true,
  clean: false,
  dts: true,
  outDir: "dist",
};

export default defineConfig([
  {
    ...base,
    entry: { "shared/index": "src/shared/index.ts" },
    platform: "neutral",
  },
  {
    ...base,
    entry: { "client/index": "src/client/index.ts" },
    platform: "browser",
    banner: { js: '"use client";' },
  },
  {
    ...base,
    entry: { "server/index": "src/server/index.ts" },
    platform: "node",
  },
]);
