---
name: variance-investigation
description: Investigate a restaurant location's inventory count variance in Varastiq — actual versus theoretical usage between counts, in units and dollars — and work out likely causes (portioning, waste, count timing) with supporting price and invoice evidence. Use when the user asks why inventory or usage is off, about shrink, over-portioning, count variance or a variance report.
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs *)
---

# Variance investigation

Run each step with `node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs run '<json>'`. If you're not connected, follow the `varastiq` skill first.

Variance compares **actual usage** with **theoretical usage**. Actual usage is opening count + delivered − wasted − closing count. Theoretical usage is sales × recipes. Positive variance means more product was used than sales explain.

1. **Scope.** Settle the location and period. With no dates, the window runs from the first completed count to the last.
2. **Pull.** Run `{"op":"getCountVariance","locationId":"…","startDate":"…","endDate":"…","limit":25}`.
   - If `insufficientCounts` is true, stop. Explain that variance needs two completed counts in the window, give `lastCountAt`, and suggest widening the dates or completing a count.
3. **Size it.** Report `totals.varianceDollars` against `totals.theoreticalUsageDollars` (variance as a % of theoretical), and compare it with `previousPeriodVarianceDollars` when present.
   - Note `totals.itemsWithoutCost`. Uncosted items aren't in the dollar total.
4. **Work the top lines** (largest `varianceDollars` first) using `likelyCause`:
   - `portioning`: more used than sold. Check recipes and portion sizes for the dishes that use the item.
   - `waste`: logged waste explains much of it. Look at waste practice.
   - `count-timing`: the counts sit days away from the period edges. Re-run with dates aligned to the count dates before concluding anything.
   - `ok`: within tolerance. Don't chase it.
5. **Rule out data issues.** For a surprising line:
   - Run `getPriceChanges` with that `item` to see whether a cost change inflated the dollars.
   - Run `lookupInvoice` for deliveries in the window to check the quantity and unit actually received. A unit mismatch (cases vs pounds) is a common false variance.
6. **Report.** Give the total variance in $ and as a % of theoretical, the trend versus the previous period, the top lines with likely causes and evidence, data caveats, and concrete checks for the kitchen.

Treat causes as hypotheses to check, not conclusions. Never assert theft or wrongdoing from variance data.
