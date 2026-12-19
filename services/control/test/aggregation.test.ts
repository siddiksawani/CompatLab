import { expect, it, vi } from "vitest";
import { aggregationScheduler } from "../src/aggregation.js";

it("coalesces bursts without losing a commit during a drain", async () => {
  const held = Promise.withResolvers<{ failed: number }>();
  const drain = vi.fn(async () => ({ failed: 0 })).mockReturnValueOnce(held.promise);
  const scheduler = aggregationScheduler(drain, vi.fn());
  const first = scheduler.wake();
  expect(scheduler.wake()).toBe(first);
  await Promise.resolve();
  expect(drain).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 20; i++) scheduler.wake();
  expect(drain).toHaveBeenCalledTimes(1);
  held.resolve({ failed: 0 });
  await scheduler.idle();
  expect(drain).toHaveBeenCalledTimes(2);
});
it("reports errors and permits a later fallback pass", async () => {
  const failed = vi.fn();
  const drain = vi
    .fn(async () => ({ failed: 0 }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ failed: 1 });
  const scheduler = aggregationScheduler(drain, failed);
  await scheduler.wake();
  await scheduler.wake();
  await scheduler.wake();
  expect(drain).toHaveBeenCalledTimes(3);
  expect(failed).toHaveBeenCalledTimes(2);
});
