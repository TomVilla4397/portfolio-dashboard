# Independent validation of the Nasdaq Net-Net screen

Review date: 2026-12-06. Reviewer: Claude Code, working in this repository. This is an independent review. Approval was not inherited from the assistant that proposed the strategy.

## Verdict: **APPROVED WITH DATA LIMITATIONS**

**The verdict covers:**
- The entry and exit rules are internally coherent. Each one is defined well enough to implement mechanically, including its boundary cases.
- The rules can be implemented honestly against public primary data (Nasdaq Trader symbol directory, SEC XBRL company facts), with explicit PASS / FAIL / UNKNOWN / NOT EVALUATED states and bound-aware logic.
- The attribution statement ("custom combined screen inspired by Graham") is accurate. The combination is **not** a historical Graham or Buffett formula.

**The verdict does not cover:**
- Profitability, expected return, risk, or suitability for any investor. No backtest was run and none is claimed.
- The correctness of the attached 2026-12-06 snapshot. **The CSV, HTML report and audit ZIP were not present in this session.** Those files were never made available here, so the snapshot counts in the brief (3,388 / 1,891 / 1,493 / JFU / GDHG …) were **not audited**. They are reproduced in this repository only as user-reported context, never as data. Section 6 below gives the audit procedure, and it can run once the files are attached.
- Final verification of any individual company. Automated SEC XBRL extraction can prove **failures** and produce **provisional** passes. A **confirmed** pass also needs a primary-source review record (see `net-net/reviews/README.md`). The brief's own Verification rule requires this, and the review record adds no new investment rule.

No material defect was found that requires changing an investment rule. The filters were **not** relaxed. Several items below are *implementation policies* that the brief asked me to define, such as minority interests and bounds. They are documented as policies, not rule changes.

---

## 1. Attribution check

| Element | Historical source | Finding |
|---|---|---|
| Buy below 2/3 of net current asset value | Graham & Dodd, *Security Analysis* (1934); Graham, *The Intelligent Investor*. Graham's working-capital ("net-net") method. | **Graham-inspired.** Graham's NCAV is current assets minus *all* liabilities and preferred claims, with current assets **at book value**. |
| Haircuts: cash 100%, receivables 75%, inventory 50% | *Security Analysis* (1934) gives *ranges* for liquidating value: receivables 75–90% (avg 80%), inventories 50–75% (avg 66⅔%). | **Custom.** The brief uses the bottom of Graham's ranges, which is stricter than his NCAV. The "NNWC" label is a later practitioner convention, not Graham's own term. |
| Sell at +50% or at the end of the second calendar year after purchase | Graham, interview in *Medical Economics*, Sept. 20 1976 ("The Simplest Way to Select Bargain Stocks"): sell after a 50% gain or, failing that, at the end of the second calendar year from purchase. *FAJ* 1976 conversation: objective 50–100%, holding limit 2–3 years. | **Graham-attributed (1976)**, but there it was attached to his *earnings-yield* method (P/E ≈ 7 at 1976 bond yields, i.e. earnings yield ≥ 2× AAA yield), not to this combination. |
| P/E < 10 | Graham's 1976 limit was ~7× (≥ 2× AAA yield), from a separate method. | **Custom threshold.** Graham's NCAV method had no P/E limit. |
| FCF > market cap | None. | **Custom**, and extremely strict (see §3). |
| Nasdaq only, USD 200m ceiling | None. | **Custom.** |
| Exit at NNWC per share | None as a stated Graham rule. | **Custom.** It is consistent in spirit, since the price reaches "value". |
| Fundamental exit (TTM earnings ≤ 0 or FCF ≤ 0) | None. | **Custom.** |
| No stop loss | Graham's 1976 rule had none. | Consistent. The rule set is **not** low-risk. |
| Buffett | Buffett's early "cigar-butt" purchases were Graham-influenced. No source shows this combined formula as Buffett's. | **Must not be attributed to Buffett.** |

Later academic work, such as Oppenheimer, *FAJ* Nov/Dec 1986, "Ben Graham's Net Current Asset Values: A Performance Update", studied NCAV < 2/3 portfolios with fixed holding periods. That work does not validate *this* rule set.

Sources consulted (secondary pages quoting the primary texts; the primary PDFs could not be fetched from this sandbox):
[Medical Economics 1976 PDF](https://alphaarchitect.com/wp-content/uploads/2011/04/Simple-and-Easy-Approach-Medical-Economics-Graham-1976.pdf),
[A Conversation with Benjamin Graham (FAJ 1976)](https://bylo.org/bgraham76.html),
[AAII: Graham's NCAV approach](https://www.aaii.com/journal/article/benjamin-graham-s-net-current-asset-value-approach),
[GuruFocus: Graham on liquidating value](https://www.gurufocus.com/news/233161/benjamin-graham-on-liquidating-value),
[CFA Institute: Oppenheimer 1986](https://rpc.cfainstitute.org/research/financial-analysts-journal/1986/ben-grahams-net-current-asset-values-a-performance-update),
[AAII: Graham's simplest approach](https://www.aaii.com/journal/article/graham-s-simplest-approach-to-selecting-stocks).

## 2. Formula check

Let `C` be the company equity market cap in USD (all ordinary classes) and `N` the adjusted NNWC in USD.

1. **Universe**: Nasdaq-listed common equity and ordinary-share ADS. Defined. Implemented from the Nasdaq Trader directory with a logged decision per symbol.
2. **Cap**: `0 < C ≤ 200,000,000`. Defined. Inclusive ceiling.
3. **Earnings**: `0 < C / E < 10`, where `E` is trailing earnings to ordinary shareholders. This is equivalent to `E > 0 and C < 10·E`. A negative P/E cannot pass. P/E = 10 fails.
4. **NNWC > 0**: implied by (5) whenever `C > 0`. Redundant but harmless. It is kept as a separate visible condition.
5. **Discount**: `C ≤ (2/3)·N`, implemented exactly as `3·C ≤ 2·N` (no 0.67 rounding).
6. **FCF**: `F > C`, where `F = OCF − cash capex` over the latest verifiable twelve months. Equality fails.
7. **Verification**: unknown is never zero and never a pass.

Coherence: (3) and (6) together need `E > C/10` and `F > C`. (5) needs `N ≥ 1.5·C`. Neither pair contradicts the other. The set is satisfiable, though rarely (see §3).

**Bounds** (the brief asked for them to be labelled separately):
- `N_low` counts only tagged, eligible components (missing = 0) and deducts upper bounds of all claims. It can prove PASS.
- `N_high` = current assets − 0.25·receivables − 0.5·inventory − liabilities − lower bounds of claims. It can prove FAIL, because every eligible asset is a current asset with weight ≤ 1.
- `C_low` / `C_high` come from share-class price bounds.
- FCF bounds: `F_high = OCF − known PP&E capex`, and `F_low = F_high − ambiguous capex` (e.g. intangibles).
- A condition PASSes only on the safe side of **both** bounds and FAILs only on the unsafe side. Otherwise it is UNKNOWN.

## 3. How restrictive is FCF > market cap? (rule kept unchanged)

`F > C` means a **free-cash-flow yield above 100%**: one year of FCF exceeds the price of the whole company. For comparison, a "cheap" stock might show an FCF yield of 10–15%.
- Combined with P/E < 10 and C ≤ ⅔·NNWC, this will usually produce **zero** confirmed candidates. An empty result is the expected, honest outcome, not a malfunction.
- Companies that pass are mostly ones whose operating cash flow carries **one-off working-capital swings**: collected receivables, customer deposits or float, or loan run-off at lenders and brokers. Fintech and financial companies are over-represented because loan and deposit flows sit in operating cash flow. The rule is kept. The scanner flags financial-style balance sheets for review and does **not** exclude them (excluding them would be a rule change I have not been authorised to make).

## 4. Exit rules check

| Rule | Check |
|---|---|
| +50% | `price ≥ 1.5 × lot purchase price`. Defined per lot. |
| NNWC per share | `price ≥ verified NNWC / ordinary shares × ordinary-per-ADS`. With bounds, it is triggered if price ≥ `N_high`/share, not triggered if price < `N_low`/share, and otherwise a review alert. If NNWC falls below the purchase price, this fires immediately and acts as a fundamental exit. That is coherent and is documented. |
| Calendar | Deadline is Dec 31 of (purchase year + 2), moved back to the last regular session on or before it. Example: any 2026 purchase → 2028-12-31 (Sunday) → **Fri 2028-12-29**. This is not 24 months: a 2026-03-15 purchase exits by 2028-12-29, not 2028-03-15. |
| Fundamental | A verified report filed after purchase with TTM earnings to ordinary ≤ 0 or TTM FCF ≤ 0. Custom rule. |
| No stop loss | Shown explicitly. Missing or stale data creates a review alert, never a synthetic target or trade. |
| Cap > 200m, P/E > 10 or FCF < cap after entry | Not exits. Implemented as such. |

## 5. Data-quality findings and policies (implementation, not rule changes)

- **Minority interests**: deduct `max(0, NCI)`, including redeemable NCI in temporary equity. A negative NCI is never added back. Unexplained residual equity (total equity − parent equity) is treated as a claim in `N_low`.
- **Preferred**: deduct `max(liquidation preference, carrying value) + dividends in arrears`. This applies only to equity- or mezzanine-classified preferred. Liability-classified preferred is already inside total liabilities and is not deducted twice. If preferred exists but its liquidation value is not tagged, `N_low` is UNKNOWN.
- **Temporary equity** of unknown nature (e.g. SPAC redeemable shares) is deducted in `N_low` and ignored in `N_high`. It gets a review flag.
- **Cash**: unrestricted only. A restricted-inclusive total without a tagged restricted amount is excluded from `N_low`.
- **Receivables**: trade receivables only. Related-party receivables are excluded. Loans receivable at financial companies are excluded from `N_low` and flagged.
- **Short-term investments**: one tag only, never summed across nested tags. Held-to-maturity and illiquid securities are flagged.
- **Period alignment**: FCF and earnings TTM come from `annual + YTD − prior YTD` or four contiguous quarters. Overlapping periods are never summed. A TTM that ends before the latest balance-sheet or income period blocks confirmation (PROVISIONAL). Foreign private issuers' 6-K interims are not machine-readable XBRL, so a 20-F filer is never auto-confirmed.
- **Shares and market cap**: SEC cover shares × price, adjusted for splits after the cover date. Multiple listed classes are bounded by min/max class price. ADS needs a verified ordinary-per-ADS ratio. An aggregator cap alone can prove a cap FAIL only with a 25% margin, and that failure is labelled "aggregator".
- **Currency**: XBRL values are in units, so no thousands/millions ambiguity exists. Non-USD values are converted at the ECB reference rate on the scan date, and the rate and date are stored.

## 6. Snapshot audit (blocked: files not provided)

To audit `Nasdaq-NetNet-Full-Screen-2026-12-06.csv`:
1. Recount the universe rows and check for duplicate symbols.
2. Recount market-cap buckets, keeping NOT EVALUATED separate from missing.
3. Re-derive status from condition columns, not from the status text. Any "PASS" whose cash-flow period ends before the latest balance sheet is PROVISIONAL (the JFU pattern).
4. Any row whose reviewed primary earnings are ≤ 0 is FAIL, whatever its quote P/E (the GDHG pattern).

Both patterns are implemented generically in `net-net/lib/rules.js` and tested with synthetic fixtures. No ticker is hard-coded.
