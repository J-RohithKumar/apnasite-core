import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    // Resolve workspace imports to source so tests do not depend on dist/.
    alias: [
      {
        find: "@apnasite-studio/commerce-core/shared",
        replacement: src("./packages/commerce-core/src/shared/index.ts"),
      },
      {
        find: "@apnasite-studio/commerce-core/plugins",
        replacement: src("./packages/commerce-core/src/plugins/index.ts"),
      },
      {
        find: "@apnasite-studio/commerce-core/client",
        replacement: src("./packages/commerce-core/src/client/index.ts"),
      },
      {
        find: "@apnasite-studio/commerce-core/server",
        replacement: src("./packages/commerce-core/src/server/index.ts"),
      },
      {
        find: "@apnasite-studio/commerce-core/admin",
        replacement: src("./packages/commerce-core/src/admin/index.ts"),
      },
      {
        find: "@apnasite-studio/commerce-core",
        replacement: src("./packages/commerce-core/src/shared/index.ts"),
      },
    ],
  },
});
