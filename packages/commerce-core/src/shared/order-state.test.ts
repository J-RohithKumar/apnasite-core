import { describe, expect, it } from "vitest";
import {
  InvalidTransitionError,
  assertItemTransition,
  assertOrderTransition,
  canTransitionItem,
  canTransitionOrder,
  isTerminalOrderStatus,
  nextOrderStatuses,
} from "./order-state";

describe("order transitions", () => {
  it("allows the happy path", () => {
    const path = ["draft", "placed", "accepted", "preparing", "ready", "completed"] as const;

    for (let index = 0; index < path.length - 1; index += 1) {
      expect(canTransitionOrder(path[index]!, path[index + 1]!)).toBe(true);
    }
  });

  it("allows cancellation before dispatch", () => {
    expect(canTransitionOrder("draft", "cancelled")).toBe(true);
    expect(canTransitionOrder("placed", "cancelled")).toBe(true);
    expect(canTransitionOrder("accepted", "cancelled")).toBe(true);
    expect(canTransitionOrder("preparing", "cancelled")).toBe(true);
    expect(canTransitionOrder("ready", "cancelled")).toBe(true);
  });

  it("rejects skips and moves out of a terminal state", () => {
    expect(canTransitionOrder("draft", "preparing")).toBe(false);
    expect(canTransitionOrder("placed", "ready")).toBe(false);
    expect(canTransitionOrder("dispatched", "cancelled")).toBe(false);
    expect(canTransitionOrder("completed", "cancelled")).toBe(false);
    expect(canTransitionOrder("cancelled", "placed")).toBe(false);
  });

  it("throws a typed error for an invalid move", () => {
    try {
      assertOrderTransition("completed", "preparing");
      throw new Error("expected assertOrderTransition to throw");
    } catch (cause) {
      expect(cause).toBeInstanceOf(InvalidTransitionError);
      const error = cause as InvalidTransitionError;
      expect(error.code).toBe("INVALID_TRANSITION");
      expect(error.entity).toBe("order");
      expect(error.from).toBe("completed");
      expect(error.to).toBe("preparing");
    }
  });

  it("exposes the next statuses without allowing mutation", () => {
    expect(nextOrderStatuses("ready")).toEqual(["dispatched", "completed", "cancelled"]);
    expect(nextOrderStatuses("completed")).toEqual([]);
  });

  it("marks completed and cancelled as terminal", () => {
    expect(isTerminalOrderStatus("completed")).toBe(true);
    expect(isTerminalOrderStatus("cancelled")).toBe(true);
    expect(isTerminalOrderStatus("ready")).toBe(false);
  });
});

describe("order item transitions", () => {
  it("allows the kitchen path", () => {
    expect(canTransitionItem("queued", "preparing")).toBe(true);
    expect(canTransitionItem("preparing", "ready")).toBe(true);
    expect(canTransitionItem("ready", "served")).toBe(true);
  });

  it("allows cancellation until served", () => {
    expect(canTransitionItem("queued", "cancelled")).toBe(true);
    expect(canTransitionItem("preparing", "cancelled")).toBe(true);
    expect(canTransitionItem("ready", "cancelled")).toBe(true);
    expect(canTransitionItem("served", "cancelled")).toBe(false);
  });

  it("rejects skips", () => {
    expect(canTransitionItem("queued", "ready")).toBe(false);
    expect(canTransitionItem("served", "cancelled")).toBe(false);
  });

  it("throws a typed error for an invalid move", () => {
    expect(() => assertItemTransition("served", "preparing")).toThrow(InvalidTransitionError);
  });
});
