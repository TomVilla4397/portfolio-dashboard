# Nasdaq Net-Net screen: approved methodology

Status: **APPROVED WITH DATA LIMITATIONS** (see [VALIDATION.md](VALIDATION.md)). This document is the reference the code implements (`net-net/lib/rules.js`, `xbrl.js`, `evaluate.js`).

## Identity and attribution
This is a **custom** combined value screen inspired by Benjamin Graham's net-net (net current asset value) approach. The combination is **not** a historical Graham or Buffett formula.
- Graham-derived: buying below two-thirds of net current asset value (*Security Analysis*, 1934), and the exit at +50% or at the end of the second calendar year after purchase (Graham, *Medical Economics*, Sept 1976, where he attached it to a different, earnings-yield method).
- Custom: P/E < 10, Nasdaq only, USD 200m ceiling, FCF > market cap, the haircut weights (the bottom of Graham's liquidation ranges), the NNWC-per-share exit, and the fundamental exit.

## States
Each condition is `PASS`, `FAIL`, `UNKNOWN` or `NOT_EVALUATED`. Each security gets one status:

| Status | Meaning |
|---|---|
| `FAIL` | At least one condition is a verified FAIL. One failure rejects the stock even if another condition is unknown. |
| `UNRESOLVED` | No verified failure, but at least one condition is UNKNOWN or NOT_EVALUATED. |
| `PROVISIONAL` | Every numeric condition passes, but confirmation is blocked: no matching primary review, stale or misaligned periods, a source conflict, a foreign issuer, a flag ending `_REVIEW`, etc. |
| `CONFIRMED` | Every condition passes on primary data, with aligned periods, no blockers, and a review record (`net-net/reviews/`) whose accessions cover every filing used. |

`NOT_EVALUATED` marks conditions after an early stage-1 failure on market cap. It means the inputs were not fetched. It does **not** mean the data is missing.

## Entry rules (all must pass)
`C` = company equity market cap in USD (all ordinary classes). `E` = trailing earnings attributable to ordinary shareholders. `N` = adjusted NNWC. `F` = FCF.

1. **Universe**: Nasdaq-listed common stock and ordinary-share ADS (`lib/universe.js`, with a logged decision per directory row). Excluded: test issues, ETFs, NextShares, warrants, rights, units, preferred shares and preferred depositary shares, debt/ETNs, and names that look like closed-end funds. SPAC common shares are kept. LP common units, beneficial-interest shares and unclassified equity are kept but flagged for review.
2. **Market cap**: `0 < C ≤ 200,000,000`.
   - Primary `C` = SEC cover-page shares (`dei:EntityCommonStockSharesOutstanding`), split-adjusted after the cover date, × price. For an ADS, the share count is divided by a verified ordinary-per-ADS ratio (`config/ads-ratios.json`).
   - Several listed classes give `[shares × min class price, shares × max class price]`.
   - If the SEC and aggregator values disagree by more than 15%, `C` becomes the range spanning both, even when the split history is known (a stale cover-page count can miss later offerings), and confirmation is blocked.
   - Aggregator-only `C` can produce FAIL only above 250m (every source must agree), and never PASS.
3. **Earnings**: `E > 0 and C < 10·E`, which is `0 < P/E < 10`.
   - `E` is `NetIncomeLossAvailableToCommonStockholdersBasic`. If that is not tagged: `NetIncomeLoss` when there is no preferred, or `NetIncomeLoss` minus tagged preferred dividends.
   - A quote P/E is stored only as evidence. A positive quote P/E with `E ≤ 0` is a FAIL with a conflict flag (the GDHG pattern).
4. **NNWC > 0**.
5. **Discount**: `3·C ≤ 2·N`, an exact two-thirds test.
6. **Cash generation**: `F > C`. Equality fails. `F = OCF − cash capex`, over the latest verifiable twelve months.
7. **Verification**: unknown is never zero and never a pass.

### Adjusted NNWC and its bounds
```
N = unrestricted cash + eligible short-term investments
  + 0.75 × eligible net trade receivables
  + 0.50 × inventory
  − ALL liabilities (current + non-current)
  − preferred claims not in liabilities (max(liquidation preference, carrying) + arrears)
  − temporary equity (redeemable preferred / NCI / SPAC redeemable shares)
  − max(0, non-controlling interests) − unexplained equity residual
```
- **Lower bound `N_low`** counts only tagged, eligible components (a missing component counts 0) and deducts the **upper** bound of every claim. It is unavailable if liabilities are unknown or if preferred exists without a tagged liquidation value. `N_low` can prove PASS.
- **Upper bound `N_high`** = current assets − 0.25·receivables − 0.5·inventory − liabilities − **lower** bounds of claims. If current assets are untagged, total assets are used instead. `N_high` can prove FAIL.
- Never counted: goodwill, fixed assets, prepaid expenses, deferred taxes, other unqualified current assets, restricted cash, related-party receivables, loans receivable at financial companies (flagged), and held-to-maturity securities (flagged).
- Cash and short-term investments are never double-counted. A combined tag wins over separate tags, and nested investment tags are never summed.
- Liabilities: the `Liabilities` tag. Otherwise `LiabilitiesAndStockholdersEquity − total equity − temporary equity` (flagged).
- Preferred recorded as a liability (mandatorily redeemable) is already inside liabilities and is not deducted again.
- Non-controlling interests: positive NCI is deducted. **Negative NCI is never added back.** Any unexplained equity between total equity and parent equity is deducted in `N_low`.
- The display shows "≥ X", "≤ Y" or "X – Y" for bounds. An exact value appears only when the bounds coincide.

### Twelve-month cash flow and earnings
- Methods, by preference:
  - `annual + YTD − prior comparable YTD`, where the YTD starts the day after the annual period ends and the prior YTD has matching start and length (±7 days);
  - four contiguous 3-month quarters;
  - the latest annual period on its own, **labelled with its own end date**.
- Overlapping YTD periods are never summed, a single quarter is never annualised, and an old annual figure is never called a current TTM.
- For each period the latest filing wins (restatements).
- If the cash-flow TTM ends before the latest balance-sheet or income period, confirmation is blocked (`CASH_FLOW_PERIOD_OLDER_THAN_LATEST_REPORT`, the JFU pattern).
- Foreign private issuers (20-F/40-F) publish interims on 6-K, which is not in XBRL. They are blocked from confirmation (`FOREIGN_ISSUER_6K_INTERIMS_NOT_MACHINE_READ`).
- Capex: `F_high = OCF − PP&E purchases` (0 if untagged). `F_low = F_high − software and intangible purchases`, and is available only if PP&E capex is tagged for the same period.

### How restrictive is FCF > market cap
It requires an FCF yield above **100%**: one year's free cash flow exceeds the price of the whole company. Most scans will show zero confirmed candidates. Passes are dominated by one-off working-capital inflows and by financial companies whose operating cash flow includes loan and deposit movements. The rule is kept unchanged. Financial-style balance sheets are flagged for review, not excluded.

## Exit rules (recorded lots)
Each lot is tracked on its own: its own +50% target and its own calendar deadline. Company-level rules (NNWC per share, fundamental exit) apply to every lot of that company.
1. Price ≥ 1.5 × recorded purchase price. This is a price return only, separate from dividends, taxes and fees.
2. Price ≥ latest verified NNWC per share (per ADS, using the verified ratio):
   - triggered if the price reaches the upper bound;
   - not triggered if the price is below the lower bound;
   - a review alert in between.
3. The last regular Nasdaq session on or before 31 December of (purchase year + 2). A 2026 purchase gives 2028-12-31, a Sunday, so the exit falls on **Friday 2028-12-29**. This is not a 24-month period.
4. A report filed after purchase showing TTM earnings to ordinary ≤ 0 or TTM FCF ≤ 0. This is a custom rule.

**There is no percentage stop loss in this version.** It is not a low-risk rule set. Market cap rising above 200m, FCF falling below a rising cap, or P/E rising above 10 are **not** exits. Missing or stale data creates a review alert, never a synthetic target or an order. No broker integration and no order execution exist.

## Calendar
`lib/calendar.js`: Nasdaq full-day holidays, including Good Friday (computus), Juneteenth (from 2022), the rule that a Saturday New Year's Day is not observed on the Friday before, Saturday→Friday and Sunday→Monday observance, and announced special closures. Times use America/New_York via `Intl`, so daylight saving is handled. The dashboard shows Asia/Jerusalem times alongside the New York session date.
