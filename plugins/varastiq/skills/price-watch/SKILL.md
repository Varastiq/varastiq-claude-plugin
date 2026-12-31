---
name: price-watch
description: Track ingredient price changes from a restaurant's vendor invoices in Varastiq, size their impact with vendor spend, and verify a change against the invoice itself. Use when the user asks what got more expensive, which vendor raised prices, whether a price change is real, or wants a weekly or monthly price watch.
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs *)
---

# Price watch

Run each step with `node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs run '<json>'`. If you're not connected, follow the `varastiq` skill first.

1. **Scope.** Settle the location and period. The default is the last 30 days. If there are several locations, run `{"op":"listLocations"}`.
2. **Changes.** Run `{"op":"getPriceChanges","locationId":"…","startDate":"…","endDate":"…","limit":50}`. Results are sorted by size of change. Split them into increases (`direction: up`) and decreases.
3. **Impact.** Run `{"op":"getVendorSpend","locationId":"…","startDate":"…","endDate":"…"}`.
   - Weigh each change by how much the location spends with that vendor. A 15% rise at a vendor that's 2% of spend matters less than a 4% rise at the main distributor.
   - State this as a qualitative ranking. The data does not give item-level volumes.
4. **Verify outliers.** For any change above about 20%, or one the user doubts, run `{"op":"lookupInvoice","locationId":"…","vendor":"…","invoiceDate":"…"}` using the change's `date` and vendor.
   - Check the line's `unitPrice` and `unit`. A unit or pack-size change, such as case vs each, can look like a price jump.
   - A `priceFlagged` line means Varastiq flagged the price variance at capture.
5. **Report.** Give the top increases with previous → current unit price, % change, vendor and date. Note which ones are verified on the invoice, any unit or pack anomalies, and the vendors to talk to.

Report only what the results show. If `truncated` is true, say the list was cut off and offer to narrow it by vendor or item.
