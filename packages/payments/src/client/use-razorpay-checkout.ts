"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PaymentIntent } from "@apnasite-studio/commerce-core/plugins";

const CHECKOUT_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

export class CheckoutDismissedError extends Error {
  readonly code = "CHECKOUT_DISMISSED";

  constructor() {
    super("checkout was dismissed before payment completed");
    this.name = "CheckoutDismissedError";
  }
}

export interface RazorpaySuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayFailure {
  error?: { code?: string; description?: string; reason?: string };
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description?: string;
  image?: string;
  order_id: string;
  prefill?: { name?: string; email?: string; contact?: string };
  notes?: Record<string, string>;
  theme?: { color?: string };
  handler: (response: RazorpaySuccess) => void;
  modal?: { ondismiss?: () => void };
}

interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", handler: (response: RazorpayFailure) => void): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

let scriptPromise: Promise<void> | null = null;

function loadCheckout(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("browser only"));
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("failed to load Razorpay checkout")));
      return;
    }

    const script = document.createElement("script");
    script.src = CHECKOUT_SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("failed to load Razorpay checkout"));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export interface UseRazorpayCheckoutOptions {
  name: string;
  description?: string;
  image?: string;
  themeColor?: string;
}

export interface RazorpayPrefill {
  name?: string;
  email?: string;
  contact?: string;
}

export function useRazorpayCheckout(options: UseRazorpayCheckoutOptions) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    let cancelled = false;
    loadCheckout()
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause : new Error(String(cause)));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pay = useCallback(
    (intent: PaymentIntent, prefill?: RazorpayPrefill): Promise<RazorpaySuccess> => {
      if (!window.Razorpay) {
        return Promise.reject(new Error("Razorpay checkout is not loaded"));
      }

      const payload = (intent.clientPayload ?? {}) as Record<string, unknown>;
      const key =
        intent.publicKey ??
        (typeof payload.key === "string" ? payload.key : undefined);

      if (!key) return Promise.reject(new Error("Razorpay key is missing from the payment intent"));

      return new Promise<RazorpaySuccess>((resolve, reject) => {
        const checkout = new window.Razorpay!({
          key,
          amount: intent.amountPaise,
          currency: intent.currency,
          name: optionsRef.current.name,
          description: optionsRef.current.description,
          image: optionsRef.current.image,
          order_id: intent.providerOrderId,
          prefill,
          theme: { color: optionsRef.current.themeColor ?? "#0f172a" },
          handler: (response) => resolve(response),
          modal: { ondismiss: () => reject(new CheckoutDismissedError()) },
        });

        checkout.on("payment.failed", (response) => {
          const description =
            response.error?.description ?? response.error?.reason ?? "payment failed";
          reject(new Error(description));
        });

        checkout.open();
      });
    },
    [],
  );

  return { ready, error, pay };
}
