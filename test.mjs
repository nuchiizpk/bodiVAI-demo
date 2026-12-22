import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const source = readFileSync("meal.js", "utf8");
const { Rhythm, totals, reconcile } = Function(
  source + ";return {Rhythm,totals,reconcile}",
)();
const food = { estimated_kcal: 200, estimated_grams: 100, name: "rice" };
assert.equal(totals([food], [0.25]).estimated_kcal, 50);
assert.equal(totals([food], [0.5]).fat_g, null);
for (const [left, f] of [
  [[], 0.2],
  [[food, food], 0.2],
  [[{ ...food, estimated_grams: 120 }], 0.2],
  [[{ ...food, estimated_grams: 20 }], 0.8],
]) {
  assert.equal(reconcile([food], left, (a) => a.name, [0.2]).result[0], f);
}
const r = new Rhythm();
for (let i = 0; i < 30; i++) r.sample(i * 100, false, 0.1, i % 2 ? 0.6 : 0.55);
assert.equal(r.chews, 0);
r.sample(3000, true, 0.3, 0.6);
r.sample(3200, false, 0.05, 0.55);
assert.equal(r.bites, 1);
for (let i = 1; i <= 24; i++)
  r.sample(3200 + i * 100, false, 0.08, i % 6 < 3 ? 0.55 : 0.59);
assert.equal(r.chews, 4);
console.log("Meal and rhythm tests passed");
