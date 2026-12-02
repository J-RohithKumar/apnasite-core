import type {
  DeliveryProvider,
  HookName,
  InvoiceIssuedEvent,
  OrderCreatedEvent,
  OrderLifecycleHooks,
  OrderStatusChangedEvent,
  PaymentCapturedEvent,
  PaymentProvider,
  PluginContext,
  PluginLogger,
} from "./contracts";

const silentLogger: PluginLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface PluginRegistryOptions {
  logger?: PluginLogger;
  /** Throw on hook failure instead of logging. Only for tests. */
  strict?: boolean;
}

/**
 * Composition root for add-ons. commerce-core owns this class and never
 * imports @apnasite-studio/payments or @apnasite-studio/delivery, so the dependency arrow
 * always points into core.
 */
export class PluginRegistry {
  private readonly payments = new Map<string, PaymentProvider>();
  private readonly deliveries = new Map<string, DeliveryProvider>();
  private readonly hooks = new Map<string, OrderLifecycleHooks>();
  private readonly logger: PluginLogger;
  private readonly strict: boolean;

  constructor(options: PluginRegistryOptions = {}) {
    this.logger = options.logger ?? silentLogger;
    this.strict = options.strict ?? false;
  }

  registerPayment(provider: PaymentProvider): this {
    if (this.payments.has(provider.id)) {
      throw new Error(`payment provider already registered: ${provider.id}`);
    }
    this.payments.set(provider.id, provider);
    return this;
  }

  registerDelivery(provider: DeliveryProvider): this {
    if (this.deliveries.has(provider.id)) {
      throw new Error(`delivery provider already registered: ${provider.id}`);
    }
    this.deliveries.set(provider.id, provider);
    return this;
  }

  registerHooks(hooks: OrderLifecycleHooks): this {
    if (this.hooks.has(hooks.id)) {
      throw new Error(`lifecycle hooks already registered: ${hooks.id}`);
    }
    this.hooks.set(hooks.id, hooks);
    return this;
  }

  payment(id: string): PaymentProvider {
    const provider = this.payments.get(id);
    if (!provider) throw new Error(`unknown payment provider: ${id}`);
    return provider;
  }

  delivery(id: string): DeliveryProvider {
    const provider = this.deliveries.get(id);
    if (!provider) throw new Error(`unknown delivery provider: ${id}`);
    return provider;
  }

  listPayments(): PaymentProvider[] {
    return [...this.payments.values()];
  }

  listDeliveries(): DeliveryProvider[] {
    return [...this.deliveries.values()];
  }

  async emitOrderCreated(event: OrderCreatedEvent, ctx: PluginContext): Promise<void> {
    await this.runHook("onOrderCreated", event, ctx);
  }

  async emitOrderStatusChanged(event: OrderStatusChangedEvent, ctx: PluginContext): Promise<void> {
    await this.runHook("onOrderStatusChanged", event, ctx);
  }

  async emitPaymentCaptured(event: PaymentCapturedEvent, ctx: PluginContext): Promise<void> {
    await this.runHook("onPaymentCaptured", event, ctx);
  }

  async emitInvoiceIssued(event: InvoiceIssuedEvent, ctx: PluginContext): Promise<void> {
    await this.runHook("onInvoiceIssued", event, ctx);
  }

  private async runHook<K extends HookName>(
    name: K,
    event: Parameters<NonNullable<OrderLifecycleHooks[K]>>[0],
    ctx: PluginContext,
  ): Promise<void> {
    const results = await Promise.allSettled(
      [...this.hooks.values()].map(async (hooks) => {
        const handler = hooks[name] as
          | ((e: typeof event, c: PluginContext) => Promise<void> | void)
          | undefined;
        if (handler) await handler(event, ctx);
      }),
    );

    for (const result of results) {
      if (result.status === "rejected") {
        if (this.strict) throw result.reason;
        this.logger.error(`lifecycle hook failed: ${name}`, {
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
      }
    }
  }
}

export function createPluginRegistry(options?: PluginRegistryOptions): PluginRegistry {
  return new PluginRegistry(options);
}
