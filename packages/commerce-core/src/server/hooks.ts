import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PluginContext, PluginLogger } from "../plugins/contracts";

export const consolePluginLogger: PluginLogger = {
  debug(message, meta) {
    console.debug(`[plugin] ${message}`, meta ?? {});
  },
  info(message, meta) {
    console.info(`[plugin] ${message}`, meta ?? {});
  },
  warn(message, meta) {
    console.warn(`[plugin] ${message}`, meta ?? {});
  },
  error(message, meta) {
    console.error(`[plugin] ${message}`, meta ?? {});
  },
};

export function createPluginContext(input: {
  supabase: SupabaseClient;
  outletId: string;
  logger?: PluginLogger;
  env?: Record<string, string | undefined>;
}): PluginContext {
  return {
    supabase: input.supabase,
    outletId: input.outletId,
    now: () => new Date(),
    logger: input.logger ?? consolePluginLogger,
    env: input.env ?? process.env,
  };
}
