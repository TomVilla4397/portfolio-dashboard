# Primary-source review records

A stock reaches **CONFIRMED** only when every automated condition passes **and** a review record in this folder
matches the filings the scan used. A record is plain JSON, one file per issuer (`CIK<number>.json`). It contains no
positions or personal data, so it is safe in a public repository.

```json
{
  "cik": 1234567,
  "symbol": "XYZ",
  "reviewedAt": "2026-12-06",
  "reviewer": "initials or role",
  "outcome": "verified",
  "accessions": ["0001234567-26-000123"],
  "checks": {
    "shareCount": { "value": 12345678, "asOf": "2026-11-01", "allClasses": true, "source": "<10-Q cover URL>" },
    "adsRatio": null,
    "postBalanceSheetCapitalRaises": "none found in 8-K / 424B filings since balance-sheet date",
    "restrictedCash": "none",
    "relatedPartyReceivables": "none",
    "securitiesLiquidity": "T-bills, Level 1",
    "preferred": { "liquidationPreference": 0, "arrears": 0 },
    "nonControllingInterests": 0,
    "capexDefinition": "PP&E purchases only; no capitalised software",
    "periodAlignment": "TTM cash flow and earnings end on the balance-sheet date"
  },
  "conditionOverrides": {},
  "notes": "free text"
}
```

- `outcome`: `verified` (all checks done and consistent), `fail` (a primary source contradicts a pass), or `unresolved`.
- `accessions` must include **every** accession the scan used (balance sheet, cash-flow parts, earnings parts, cover-page shares).
  A new filing therefore invalidates the review automatically, and the stock falls back to PROVISIONAL.
- `conditionOverrides` records a reviewed finding for one condition, e.g.
  `{ "earnings": { "state": "FAIL", "why": "Reported TTM net loss attributable to ordinary shareholders" } }`.
  A reviewed FAIL takes precedence over a contradictory aggregator value (the GDHG pattern).
