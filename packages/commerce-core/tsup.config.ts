import { defineConfig } from "tsup";

const external = [
  "react",
  "react-dom",
  "next",
  "next/headers",
  "server-only",
  "@supabase/supabase-js",
  "@supabase/ssr",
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
    entry: {
      "shared/index": "src/shared/index.ts",
      "plugins/index": "src/plugins/index.ts",
    },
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
  {
    ...base,
    entry: { "admin/index": "src/admin/index.ts" },
    platform: "browser",
    banner: { js: '"use client";' },
  },
]);
