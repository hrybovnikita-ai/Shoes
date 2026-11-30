import test from "node:test";
import assert from "node:assert/strict";
import { normalizeReturnStatus, returnTimelineSteps } from "../src/returns/returnSteps.js";

test("normalizeReturnStatus maps legacy values", () => {
  assert.equal(normalizeReturnStatus("requested"), "pending");
  assert.equal(normalizeReturnStatus("received"), "processing");
  assert.equal(normalizeReturnStatus("approved"), "approved");
});

test("returnTimelineSteps marks current step", () => {
  const steps = returnTimelineSteps("processing", [{ status: "pending" }, { status: "approved" }]);
  const current = steps.find((s) => s.current);
  assert.equal(current?.id, "processing");
  assert.ok(steps.find((s) => s.id === "pending")?.complete);
});