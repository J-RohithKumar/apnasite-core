import "server-only";

import type { PluginRegistry } from "@apnasite-studio/commerce-core/plugins";
import { createOwnRiderProvider, type OwnRiderOptions } from "./own-rider";
import {
  createShiprocketCourierProvider,
  type ShiprocketCourierOptions,
} from "./shiprocket-courier";
import { createShiprocketQuickProvider, type ShiprocketQuickOptions } from "./shiprocket-quick";

export interface DeliveryCompositionOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  quick?: Omit<ShiprocketQuickOptions, "env" | "fetchImpl">;
  courier?: Omit<ShiprocketCourierOptions, "env" | "fetchImpl">;
  ownRider?: Omit<OwnRiderOptions, "env">;
}

/**
 * Builds every provider. Constructing a provider does not read env; a missing
 * key only fails when that provider is actually used.
 */
export function createDeliveryProviders(options: DeliveryCompositionOptions = {}) {
  const env = options.env ?? process.env;
  return {
    shiprocketQuick: createShiprocketQuickProvider({
      env,
      fetchImpl: options.fetchImpl,
      ...options.quick,
    }),
    shiprocketCourier: createShiprocketCourierProvider({
      env,
      fetchImpl: options.fetchImpl,
      ...options.courier,
    }),
    ownRider: createOwnRiderProvider({ env, ...options.ownRider }),
  };
}

export function registerDeliveryProviders(
  registry: PluginRegistry,
  options: DeliveryCompositionOptions = {},
): PluginRegistry {
  const providers = createDeliveryProviders(options);
  registry.registerDelivery(providers.shiprocketQuick);
  registry.registerDelivery(providers.shiprocketCourier);
  registry.registerDelivery(providers.ownRider);
  return registry;
}

export * from "./env";
export * from "./http";
export * from "./webhook";
export * from "./shiprocket-quick";
export * from "./shiprocket-courier";
export * from "./own-rider";
