import "server-only";

export class PaymentConfigError extends Error {
  readonly code = "PAYMENT_CONFIG";

  constructor(readonly variable: string) {
    super(`missing payment configuration: ${variable}`);
    this.name = "PaymentConfigError";
  }
}

export class PaymentProviderError extends Error {
  readonly code = "PAYMENT_PROVIDER";

  constructor(
    readonly provider: string,
    message: string,
    readonly status?: number,
    readonly details?: unknown,
  ) {
    super(`${provider}: ${message}`);
    this.name = "PaymentProviderError";
  }
}

export class WebhookSignatureError extends Error {
  readonly code = "WEBHOOK_SIGNATURE";

  constructor(readonly provider: string) {
    super(`${provider}: webhook signature verification failed`);
    this.name = "WebhookSignatureError";
  }
}

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  apiBaseUrl: string;
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name];
  if (!value) throw new PaymentConfigError(name);
  return value;
}

export function readRazorpayConfig(
  env: Record<string, string | undefined> = process.env,
): RazorpayConfig {
  return {
    keyId: required(env, "RAZORPAY_KEY_ID"),
    keySecret: required(env, "RAZORPAY_KEY_SECRET"),
    webhookSecret: required(env, "RAZORPAY_WEBHOOK_SECRET"),
    apiBaseUrl: env.RAZORPAY_API_BASE_URL ?? "https://api.razorpay.com/v1",
  };
}
