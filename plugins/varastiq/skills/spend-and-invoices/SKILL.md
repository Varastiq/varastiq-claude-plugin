---
name: spend-and-invoices
description: Answer questions about a restaurant location's purchasing from Varastiq — spend by vendor for a period, vendor concentration, and finding a specific invoice with its line items. Use when the user asks how much they spent, with whom, to compare periods, or to find, check or summarize an invoice.
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs *)
---

# Spend and invoices

Run each step with `node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs run '<json>'`. If you're not connected, follow the `varastiq` skill first.

## Spend

1. Run `{"op":"getVendorSpend","locationId":"…","startDate":"…","endDate":"…"}`. The default period is the last 30 days. Add `"vendor":"…"` to focus on one vendor.
2. Report `totalSpend`, `invoiceCount`, the top vendors with `spend`, `invoices` and `sharePct`, and their first and last invoice dates.
3. **Compare periods** by running the same op for the prior period of equal length, then show the change per vendor. Don't compare across different period lengths without saying so.
4. **Concentration.** If one vendor's `sharePct` is above about 50%, point it out. It matters for pricing leverage.

## Invoices

1. Run `{"op":"lookupInvoice","locationId":"…","invoiceNumber":"…"}`, or `{"op":"lookupInvoice","locationId":"…","vendor":"…","invoiceDate":"YYYY-MM-DD"}`.
2. With three or fewer matches, line items are included. With more, narrow the search by `invoiceNumber`.
3. When summarizing an invoice:
   - Check that the line `total`s roughly add up to the invoice `total`, and say so if they don't. Invoices can include freight, tax or credits that aren't lines.
   - Point out `priceFlagged` lines.
   - Name the unit on every quantity.

Totals are invoice totals as captured in Varastiq. Invoices that failed capture aren't included. If a known invoice is missing, suggest checking it was captured in Varastiq.
