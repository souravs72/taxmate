import { test } from "node:test";
import assert from "node:assert/strict";
import { completedPeriod } from "../src/lib/uaePeriod.ts";

test("company calendar, stagger and leap dates", () => {
  assert.deepEqual(completedPeriod("2024-03-01", "Monthly"), {
    start: "2024-02-01",
    end: "2024-02-29",
  });
  assert.deepEqual(completedPeriod("2026-01-01", "Monthly"), {
    start: "2025-12-01",
    end: "2025-12-31",
  });
  assert.deepEqual(completedPeriod("2026-12-21", "Quarterly", "2025-02-01"), {
    start: "2026-08-01",
    end: "2026-10-31",
  });
  assert.deepEqual(completedPeriod("2026-01-01", "Quarterly", "2025-10-01"), {
    start: "2025-10-01",
    end: "2025-12-31",
  });
});
test("no guess for missing, exceptional, invalid or unfinished periods", () => {
  for (const input of [
    [],
    ["bad"],
    ["2026-02-31"],
    ["2026-02-01"],
    ["2026-02-01", "Quarterly"],
    ...["2026-01-01", "2025-01-02", "2026-02-30", "bad"].map((a) => [
      "2026-02-01",
      "Quarterly",
      a,
    ]),
  ])
    assert.equal(completedPeriod(...input), null);
});
