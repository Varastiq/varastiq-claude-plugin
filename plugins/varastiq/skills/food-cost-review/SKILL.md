---
name: food-cost-review
description: Review a restaurant location's food cost and plate margins for a period from Varastiq — period food cost %, the menu items driving cost, thin-margin items, items with no cost, and the ingredient price moves behind them. Use when the user asks how food cost is doing, which dishes cost too much or earn too little, or wants a food cost review or menu pricing check.
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs *)
---

# Food cost review

Run each step with `node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs run '<json>'`. If you're not connected, follow the `varastiq` skill first.

1. **Scope.** Settle the location and period. The default period is the last full month. With more than one location, run `{"op":"listLocations"}` and confirm with the user.
2. **Pull.** Run `{"op":"getFoodCostByItem","locationId":"…","startDate":"…","endDate":"…","sortBy":"revenue","limit":50}`.
3. **Check coverage first.**
   - Report `summary.foodCostPct` together with `summary.itemsCosted` / `summary.items`.
   - If `itemsWithoutCost` > 0, list those items (`costStatus` other than `matched`) before any conclusions. Uncosted items make the % unreliable, and fixing their recipes or costs in Varastiq is usually the first action.
4. **Find the drivers.** Re-run with `"sortBy":"foodCostPct"` for the highest-cost items and `"sortBy":"marginDollars"` for the profit leaders. Call out:
   - **Cost drivers:** high `foodCostPct` with meaningful `revenue`.
   - **Thin margins:** low `plateMargin`, especially on high `unitsSold`.
   - Menu-engineering classes (`menuClass`) when present.
5. **Explain.** For the top drivers, run `{"op":"getPriceChanges","locationId":"…","startDate":"…","endDate":"…","direction":"up"}` and connect increases to the dishes that use those ingredients. If an item name doesn't obviously map to a dish, say so rather than guessing.
6. **Report.** Give the period food cost %, the coverage caveat, the top 3–5 drivers with numbers, the price moves behind them, and suggested checks (re-price, re-portion, re-cost the recipe). Label any target % you mention as the user's, or as a typical industry range. Varastiq doesn't define one.

Never invent costs or recipes. Every figure must come from a runner result, quoted with its location and period.
