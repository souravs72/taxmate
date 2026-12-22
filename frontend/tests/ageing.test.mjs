import test from "node:test";
import assert from "node:assert/strict";
import { ageingBars } from "../src/screens/dashboard/ageing.ts";

const row = { label: "Company", party: "001", buckets: [0, 10, 0, 0, 25.25], total: 35.25 };
test("ageing bars retain amounts and scale every party against the same maximum", () => {
  const data = { rows: [row], others: { count: 3, buckets: [0, 0, 70.5, 0, 0], total: 70.5 } };
  const bars = ageingBars(data);
  assert.deepEqual(bars[0], { ...row, width: 50 });
  assert.equal(bars[1].width, 100);
  assert.equal(bars[1].party, null);
  assert.equal(data.rows.length, 1);
});
test("no residual, no parties or all amounts rounded to zero", () => {
  assert.deepEqual(ageingBars({ rows: [], others: null }), []);
  assert.equal(ageingBars({ rows: [row], others: null })[0].width, 100);
  assert.equal(ageingBars({ rows: [{ ...row, total: 0, buckets: [0,0,0,0,0] }], others: null })[0].width, 0);
});
