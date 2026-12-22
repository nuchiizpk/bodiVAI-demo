const keys = [
  "estimated_kcal",
  "protein_g",
  "carbs_g",
  "fat_g",
  "estimated_grams",
];
function totals(items, fractions) {
  return Object.fromEntries(
    keys.map((k) => [
      k,
      items.every(
        (a, i) => !fractions[i] || (Number.isFinite(a[k]) && a[k] >= 0),
      )
        ? items.reduce(
            (s, a, i) => s + (fractions[i] ? a[k] * fractions[i] : 0),
            0,
          )
        : null,
    ]),
  );
}
function reconcile(items, left, names, prior) {
  const result = [...prior],
    matched = [];
  items.forEach((a, i) => {
    const name = names(a),
      hits = left.filter((b) => names(b) === name);
    if (
      !name ||
      hits.length !== 1 ||
      items.filter((b) => names(b) === name).length !== 1
    )
      return;
    const g = hits[0].estimated_grams;
    if (
      Number.isFinite(a.estimated_grams) &&
      a.estimated_grams > 0 &&
      Number.isFinite(g) &&
      g >= 0 &&
      g <= a.estimated_grams
    ) {
      result[i] = 1 - g / a.estimated_grams;
      matched.push(i);
    }
  });
  return { result, matched };
}
class Rhythm {
  bites = 0;
  chews = 0;
  lastBite = -Infinity;
  last = -Infinity;
  sample(t, near, gap, jaw) {
    if (t - this.last > 450) {
      this.open = false;
      this.low = jaw;
      this.high = null;
      this.lastPeak = 0;
      this.period = 0;
      this.armed = false;
    }
    this.last = t;
    if (near && gap > 0.19 && t - this.lastBite > 1800) {
      this.open = true;
      this.contact = t;
    }
    if (this.open && t - this.contact > 1700) this.open = false;
    if (this.open && !near && gap < 0.12) {
      this.open = false;
      this.bites++;
      this.lastBite = t;
      this.armed = true;
      this.low = jaw;
      this.high = null;
      this.lastPeak = 0;
      this.period = 0;
    }
    if (!this.armed || t - this.lastBite > 25000 || gap > 0.26) {
      this.lastPeak = 0;
      this.high = null;
      this.low = jaw;
      this.period = 0;
      return;
    }
    this.low = Math.min(this.low, jaw);
    if (jaw - this.low > 0.018) this.high = Math.max(this.high ?? jaw, jaw);
    if (this.high !== null && this.high - jaw > 0.014) {
      const dt = t - this.lastPeak;
      if (this.lastPeak && dt >= 360 && dt <= 1150) {
        if (this.period && Math.abs(dt - this.period) < 0.3 * this.period)
          this.chews += this.confirmed ? 1 : 3;
        else this.confirmed = false;
        this.period = dt;
      } else {
        this.period = 0;
        this.confirmed = false;
      }
      if (
        this.period &&
        this.chews > 0 &&
        this.prevPeriod &&
        Math.abs(dt - this.prevPeriod) < 0.3 * this.prevPeriod
      )
        this.confirmed = true;
      this.prevPeriod = this.period;
      this.lastPeak = t;
      this.high = null;
      this.low = jaw;
    }
  }
}
