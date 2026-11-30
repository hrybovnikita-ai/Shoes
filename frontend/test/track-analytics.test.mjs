import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trackAnalyticsSafe } from "../src/lib/trackAnalytics.js";

test("missing trackAnalytics does not throw (App.jsx crash regression)", async () => {
  await assert.doesNotReject(() => trackAnalyticsSafe({}, { type: "page_view" }));
  await assert.doesNotReject(() => trackAnalyticsSafe(null, { type: "page_view" }));
});

test("synchronous throw and rejected promise are swallowed", async () => {
  const boom = {
    trackAnalytics() {
      throw new TypeError("sync");
    },
  };
  const rejected = {
    trackAnalytics() {
      return Promise.reject(new Error("network"));
    },
  };
  assert.deepEqual(await trackAnalyticsSafe(boom, {}), { recorded: false });
  assert.deepEqual(await trackAnalyticsSafe(rejected, {}), { recorded: false });
});

test("shoesAPI exports trackAnalytics posting to /events/analytics", () => {
  const source = readFileSync(new URL("../src/api.js", import.meta.url), "utf8");
  assert.match(source, /trackAnalytics:\s*\(event\)\s*=>/);
  assert.match(source, /request\("\/events\/analytics"/);
});