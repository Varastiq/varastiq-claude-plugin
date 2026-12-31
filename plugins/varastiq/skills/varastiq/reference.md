# Varastiq Insights contract reference

Contract `varastiq.insights` version **1.1.0** (hash `bd34c713b4a8d072`). Generated from the API contract; do not edit.

Every operation is a **read** (`tier: read`). Submit one command at a time:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/varastiq.mjs run '{"op":"<operation>", ...params}'
```

Unknown parameters are rejected. The runner validates locally before anything is sent, and the API validates again.

## `listLocations` — List shared locations

Locations this connection may read, with the locationId every other op accepts.

_No parameters._

Result fields: locations, note.

## `getPriceChanges` — Ingredient price changes

Unit-price increases/decreases between consecutive vendor invoices for one location, largest change first.

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `startDate` | date `YYYY-MM-DD` | no | Period start (YYYY-MM-DD). Default: 30 days before endDate. |
| `endDate` | date `YYYY-MM-DD` | no | Period end (YYYY-MM-DD). Default: today. |
| `vendor` | string | no | Vendor name (case-insensitive "contains") |
| `item` | string | no | Item name (case-insensitive "contains") |
| `direction` | `up` \| `down` | no | Only increases (up) or decreases (down). |
| `limit` | integer 1-100 | no | Rows to return, 1-100. Default `25`. |

Result fields: location, period, totalMatches, returned, truncated, changes, basis.

## `getFoodCostByItem` — Food cost by menu item

Menu-item sales, theoretical plate cost, food cost % and plate margin for one location and period, with a period summary.

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `startDate` | date `YYYY-MM-DD` | no | Period start (YYYY-MM-DD). Default: 30 days before endDate. |
| `endDate` | date `YYYY-MM-DD` | no | Period end (YYYY-MM-DD). Default: today. |
| `menuItem` | string | no | Menu item name (case-insensitive "contains") |
| `category` | string | no | Menu-engineering class (star, plowhorse, puzzle, dog) (case-insensitive "contains") |
| `sortBy` | `revenue` \| `foodCostPct` \| `marginDollars` \| `units` | no | Descending sort. Default `revenue`. |
| `limit` | integer 1-100 | no | Rows to return, 1-100. Default `25`. |

Result fields: location, period, summary, totalMatches, returned, truncated, items, basis.

## `getCountVariance` — Inventory count variance

Actual vs theoretical ingredient usage between the first and last completed counts in a period, in units and dollars, largest first.

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `startDate` | date `YYYY-MM-DD` | no | Period start; omit both dates to use all completed counts. |
| `endDate` | date `YYYY-MM-DD` | no | Period end. |
| `item` | string | no | Ingredient name (case-insensitive "contains") |
| `limit` | integer 1-100 | no | Rows to return, 1-100. Default `25`. |

Result fields: location, period, insufficientCounts, countsInWindow, lastCountAt, message  **or**  location, period, insufficientCounts, openingCountAt, closingCountAt, countsInWindow, totals, previousPeriodVarianceDollars, totalMatches, returned, truncated, lines, basis.

## `getVendorSpend` — Spend by vendor

Invoice spend by vendor for one location and period, with invoice counts and share of total.

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `startDate` | date `YYYY-MM-DD` | no | Period start (YYYY-MM-DD). Default: 30 days before endDate. |
| `endDate` | date `YYYY-MM-DD` | no | Period end (YYYY-MM-DD). Default: today. |
| `vendor` | string | no | Vendor name (case-insensitive "contains") |
| `limit` | integer 1-50 | no | Rows to return, 1-50. Default `20`. |

Result fields: location, period, totalSpend, invoiceCount, totalMatches, returned, truncated, vendors, basis.

## `lookupInvoice` — Look up an invoice

A captured vendor invoice at one location by invoiceNumber, or by vendor + invoiceDate, with line items when few match.

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `invoiceNumber` | string | no | Invoice number (exact, case-insensitive). |
| `vendor` | string | no | Vendor name (case-insensitive "contains") |
| `invoiceDate` | date `YYYY-MM-DD` | no | Invoice date (YYYY-MM-DD). |

Result fields: location, found, invoices, note, message.

## `getLivePnl` — Live P&L

Net sales, checks, all-in labor (hourly + salary + payroll tax), cost of goods, prime cost, sales per labor hour and a same-dates-last-year comparison for one location. Default period is last night.

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `period` | `yesterday` \| `week_to_date` \| `month_to_date` \| `last_month` \| `custom` | no | yesterday = last night in the location time zone. custom needs startDate and endDate. Default `yesterday`. |
| `startDate` | date `YYYY-MM-DD` | no | custom only: period start (YYYY-MM-DD). |
| `endDate` | date `YYYY-MM-DD` | no | custom only: period end (YYYY-MM-DD). |

Result fields: location, period, label, timeZone, netSales, checks, avgCheck, labor, cogs, primeCost, primeCostPct, salesPerLaborHour, lastYear, dataThrough, notes, basis.

## `getDailySales` — Daily sales

Net sales, checks, average check, guests and discounts per business day for one location (POS-connected locations).

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `startDate` | date `YYYY-MM-DD` | no | Period start (YYYY-MM-DD). Default: 30 days before endDate. |
| `endDate` | date `YYYY-MM-DD` | no | Period end (YYYY-MM-DD). Default: today. |
| `limit` | integer 1-366 | no | Rows to return, 1-366. Default `31`. |

Result fields: location, period, totalMatches, returned, truncated, totals, days, note, basis.

## `getLaborSummary` — Labor summary

Hourly labor dollars and hours, prorated salary, payroll tax, all-in labor % of sales and sales per labor hour for one location and period, with POS labor per day.

| Param | Type | Required | Notes |
| --- | --- | --- | --- |
| `locationId` | string | no | Location to query. Optional when the connection shares one location; see listLocations. |
| `startDate` | date `YYYY-MM-DD` | no | Period start (YYYY-MM-DD). Default: 30 days before endDate. |
| `endDate` | date `YYYY-MM-DD` | no | Period end (YYYY-MM-DD). Default: today. |
| `limit` | integer 1-366 | no | Rows to return, 1-366. Default `31`. |

Result fields: location, period, totals, totalMatches, returned, truncated, days, notes, basis.

## Error codes

| Code | Meaning |
| --- | --- |
| `INVALID_COMMAND` | The command does not match the contract; see issues. |
| `UNAUTHENTICATED` | No valid Varastiq connection. Run `varastiq login`. |
| `LOCATION_REQUIRED` | Several locations are shared; pass locationId. |
| `LOCATION_NOT_SHARED` | That location is not shared with this connection. |
| `NO_LOCATIONS` | No shared locations remain on this connection. |
| `INVALID_DATE` | A date is malformed or the range is reversed. |
| `RANGE_TOO_LARGE` | Date ranges are limited to one year. |
| `LOOKUP_INPUT` | lookupInvoice needs invoiceNumber, or vendor and invoiceDate. |
| `PERIOD_INPUT` | A custom period needs startDate and endDate; other periods take neither. |
| `VARIANCE_NOT_COSTED` | Variance exists but could not be priced. |
| `RATE_LIMITED` | Too many requests; wait a minute. |
| `UNAVAILABLE` | Temporarily unavailable. |
