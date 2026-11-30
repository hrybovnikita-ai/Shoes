import test from "node:test";
import assert from "node:assert/strict";
import { successTimeline } from "../src/tracking/orderSteps.js";

test("success timeline maps Postgres fulfillment to four shopper-facing steps", () => {
  const processing = successTimeline("processing");
  assert.equal(processing[0].complete, true);
  assert.equal(processing[1].current, true);
  assert.equal(processing[3].complete, false);
  const delivered = successTimeline("delivered");
  assert.ok(delivered.every((s) => s.complete));
});