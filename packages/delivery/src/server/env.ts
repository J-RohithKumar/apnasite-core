import "server-only";

export class DeliveryConfigError extends Error {
  readonly code = "DELIVERY_CONFIG";

  constructor(readonly variable: string) {
    super(`missing delivery configuration: ${variable}`);
    this.name = "DeliveryConfigError";
  }
}

export class DeliveryProviderError extends Error {
  readonly code = "DELIVERY_PROVIDER";

  constructor(
    readonly provider: string,
    message: string,
    readonly status?: number,
    readonly details?: unknown,
  ) {
    super(`${provider}: ${message}`);
    this.name = "DeliveryProviderError";
  }
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name];
  if (!value) throw new DeliveryConfigError(name);
  return value;
}

export interface ShiprocketQuickConfig {
  baseUrl: string;
  token: string;
  webhookSecret: string | null;
  quotePath: string;
  createPath: string;
  cancelPath: string;
}

export interface ShiprocketCourierConfig {
  baseUrl: string;
  email: string;
  password: string;
  billingEmail: string;
  webhookSecret: string | null;
}

export interface OwnRiderConfig {
  whatsappNumber: string;
  appUrl: string;
  linkSecret: string;
}

export function readShiprocketQuickConfig(
  env: Record<string, string | undefined> = process.env,
): ShiprocketQuickConfig {
  return {
    baseUrl: required(env, "SHIPROCKET_QUICK_BASE_URL").replace(/\/+$/, ""),
    token: required(env, "SHIPROCKET_QUICK_TOKEN"),
    webhookSecret: env.SHIPROCKET_QUICK_WEBHOOK_SECRET ?? null,
    quotePath: env.SHIPROCKET_QUICK_QUOTE_PATH ?? "/quotes",
    createPath: env.SHIPROCKET_QUICK_CREATE_PATH ?? "/orders",
    cancelPath: env.SHIPROCKET_QUICK_CANCEL_PATH ?? "/orders/{id}/cancel",
  };
}

export function readShiprocketCourierConfig(
  env: Record<string, string | undefined> = process.env,
): ShiprocketCourierConfig {
  return {
    baseUrl: (env.SHIPROCKET_COURIER_BASE_URL ?? "https://apiv2.shiprocket.in/v1/external").replace(
      /\/+$/,
      "",
    ),
    email: required(env, "SHIPROCKET_EMAIL"),
    password: required(env, "SHIPROCKET_PASSWORD"),
    billingEmail: env.SHIPROCKET_BILLING_EMAIL ?? "orders@example.com",
    webhookSecret: env.SHIPROCKET_WEBHOOK_SECRET ?? null,
  };
}

export function readOwnRiderConfig(
  env: Record<string, string | undefined> = process.env,
): OwnRiderConfig {
  return {
    whatsappNumber: required(env, "OWN_RIDER_WHATSAPP_NUMBER"),
    appUrl: required(env, "NEXT_PUBLIC_APP_URL").replace(/\/+$/, ""),
    linkSecret: required(env, "DELIVERY_LINK_SECRET"),
  };
}
