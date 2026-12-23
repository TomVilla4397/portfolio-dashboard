# Net-Net research scanner (handoff)

> **עדכון 21.12.2026.** לשונית Research נבנית עכשיו מ-`shortlist.json` (מאזנים מדוחות החברות + מסקנות):
> `node research/net-net/dashboard/build-shortlist.mjs`, ובדיקה עם `check-shortlist.cjs`.
> הבנייה הישנה (`build.mjs`, `research.js`, `template.html`) מציגה נתוני Yahoo ומיועדת לשימוש מקומי בלבד.
> פלט סריקה נשמר ב-`out/` (מחוץ ל-Git). אימות מול SEC: כותבים כתובות ב-`research/filings/request.txt`, וה-workflow `research-filings` מוריד אותן.
> סטופ, יעד ומחיר כניסה: [`research/core/METHOD.md`](../core/METHOD.md).

A portable command-line scanner for the agreed four-rule screen. It writes derived results only. It never places orders, contacts a broker, scores or ranks names, or makes recommendations. It also reads no holdings, orders, stops or private configuration.

The Research tab UI is **not** part of this branch. It is delivered separately as a patch, and its base commit is stated with it. The old GitHub Pages clone of this repository is not the live private dashboard. Integration into the private dashboard is handled by the owner.

> **עדכון 23.12.2026.** פקודה אחת לכל השווקים ולפקודות הברוקר: `node research/netnet.mjs`.
> אירופה וישראל נסרקות עכשיו דרך `world/`, מה-screener של Yahoo. הסורקים הישנים (`global/`, `tase/`) נשארו לשימוש נפרד.
> מניה שלא נסחרה ביום הסריקה מקבלת את הסגירה האחרונה, עד 7 ימים אחורה. קודם היא נפלה על "אין מחיר".

## The screen (unchanged; all comparisons strict)

1. Operating-company shares, primary listing on a U.S. or major European exchange.
   - Excluded: funds, ETFs, SPACs, trusts, LP units, warrants, rights, units, preferreds and notes.
   - Duplicate listings and share classes of one issuer collapse into one row.
2. USD market cap **< $200M**, from a verified SEC cover-page share count × a verified regular-session price, with a dated ECB FX rate when the price is not in USD.
3. Trailing 12-month free cash flow (operating cash flow − cash capex) **> market cap**.
4. Trailing P/E **> 0 and < 10**, from positive trailing earnings.

NNWC is **not** a rule. It is computed only after a name matches and is shown as a second-pass check. One-off cash-flow and earnings drivers (for example legal settlements) are listed under each match for review. They never change the filter.

### Missing data is held, never zero-filled

Each rule is evaluated on an interval. A name fails only when the verified bounds make the failure certain. Otherwise it is **held**, with every missing or unverified input named in `held.csv`, in one of three categories:

| Category | Meaning |
|---|---|
| `missing issuer` | No SEC filer mapping for the ticker, or no machine-readable (XBRL) financial statements. |
| `missing price` | No verified regular-session price for the scan date. |
| `missing or unverified input` | One of these:<br>• cash capex not tagged<br>• stale filings (domestic > 200 days, foreign private issuer > 430 days)<br>• stale share count (> 150 / 456 days)<br>• a split after the share-count date<br>• SEC vs provider share-count conflict > 15%<br>• ADS without a ratio<br>• the TTM period is older than the latest report |

### Coverage

`coverage.csv` has one row per venue in the registry (`lib/universe.js`), screened or not. Growth segments have their own rows.

**Screened:** U.S. exchange listings from the Nasdaq Trader symbol directories (`nasdaqlisted.txt`, `otherlisted.txt`):
- Nasdaq
- NYSE
- NYSE American
- NYSE Arca
- Cboe BZX
- IEX
- NYSE Texas
- directory code M

Fundamentals come from SEC XBRL (`data.sec.gov`).

**Not screened (labelled separately):**
- U.S. OTC: out of scope, because it is not an exchange listing.
- 26 major European venues and growth segments: LSE Main Market, AIM, Xetra/Frankfurt, Scale, the Euronext markets and their Growth/Access/Expand segments, SIX, BME, BME Growth, Nasdaq Nordic, First North, Wiener Börse, GPW and Athens.

  These have no adapter yet. Their official listing directories and the ESEF filings repository were not reachable from the build environment. A European adapter needs:
  - a listing directory per venue;
  - an IFRS/ESEF source for OCF, capex, earnings and the share count;
  - the venue's regular-session hours.

## Research layer (branch `claude/net-net-audit`)

`lib/research.js` adds context next to the four rules. **The four rules and `classify()` are unchanged.** Every threshold is an explicit assumption in `ASSUMPTIONS` (also written to `run.json`).

| Added | What it does |
|---|---|
| Per-rule status | `Confirmed` / `Failed` / `Unresolved` for rules 1–4 (`ruleStatus`), mirroring `classify()`. |
| Classic Graham screen | NCAV = current assets − total liabilities − senior claims. Passes when market cap ≤ ⅔ × NCAV (lower bound). Run on the same < $200M universe, so it shows what the FCF rule misses. Unresolved for lenders and unclassified balance sheets. |
| NCAV vs NNWC | Reported separately. NNWC keeps its haircuts (cash 100%, receivables 75%, inventory 50%, other current assets 0%). |
| Reported vs normalized | FCF less one-off cash inflows (settlements, insurance, tax refunds) and less net working-capital release; earnings less tagged pre-tax one-offs. Shown side by side; never used by the rules. |
| Lenders | SEC SIC 6000–6199, or loans > 50% of assets. Lender FCF = OCF − capex − net investment in finance receivables, when tagged. |
| Dilution | Change in cover-page shares over about a year. |
| Liquidity | Median daily traded value over the chart window, with zero-volume sessions counted. |
| Minor units | `GBp`/`GBX` (pence) and `ILA` (agorot) are converted at 1/100 of the dated major-currency rate. |
| Interesting tier | For names that miss the screen: cap < $250M and at least 2 of 3 tests on **normalized** figures and the cap's upper bound: FCF/cap ≥ 0.20 (lender FCF for lenders), 0 < P/E < 12.5, cap ≤ NCAV. Unverified inputs count as unknown, never as a pass, and turn a Yes into Unresolved. Flags (dilution > 10% in ~12 months, median daily value < $50k or unknown, one-offs/working capital > 25% of reported FCF, lender, NCAV ≤ 0) are shown, never used to exclude. |
| Lists | `confirmed`, `unresolved`, `near-miss` (fails exactly one of rules 2–4, within cap < $250M, FCF/cap ≥ 0.75 or P/E < 12.5), `interesting` (fails the screen, passes the tier) and `failed`. |
| Fixes | Marketable securities tagged without a "Current" suffix now count in the NNWC lower bound when they fit inside current assets. Equal-count share classes, which companyfacts can merge, are held. |

New outputs: `results.csv` (one row per evaluated issuer), `interesting.csv` (tier passes outside the confirmed list) and `classic.csv` (classic passes). Names that could pass a tier test are priced and get the one-off pass, so a run makes more price and companyfacts requests than before. Israel (TASE) has coverage rows; like Europe, it has no adapter yet.

## Run

Requires Node ≥ 20. There are no dependencies to install.

```bash
# Synthetic tests (no network)
node --test research/net-net/test/*.test.mjs

# Snapshot: completed regular-session close on a past date
SEC_USER_AGENT="Your Name your@email" node research/net-net/scan.mjs --mode snapshot --asof 2026-12-07

# Discovery: latest regular-session prices now, market-wide (fresh bulk prices, so names can enter or re-enter after a move)
SEC_USER_AGENT="Your Name your@email" node research/net-net/scan.mjs --mode discover
```

Options:

| Option | Default | Use |
|---|---|---|
| `--out DIR` | `research/net-net/out/<mode>` | Output directory. Git-ignored. |
| `--cache DIR` | `research/net-net/.cache` | Raw provider data, kept only here. Git-ignored. |
| `--cik-map FILE` | fetched from `www.sec.gov/files/company_tickers_exchange.json` | Ticker→CIK file in that layout: `{fields:[cik,name,ticker,exchange], data:[...]}`. |
| `--bulk-dir DIR` | fetched from the Nasdaq screener API | `nasdaq.json`, `nyse.json`, `amex.json` in the screener API layout. Used only for the prefilter and the conflict check, never as a verified price. |
| `--ads-ratios FILE` | none | `{ "TICKER": ratio }`. Without a ratio an ADS is held. |

About `SEC_USER_AGENT`: SEC asks automated tools to declare a contact. `data.sec.gov` answers a generic agent, but `www.sec.gov` (the ticker file) refuses requests without a contact. Set `SEC_USER_AGENT` in your own shell or CI secret, or pass `--cik-map`. Never commit it.

A first full run makes about 4,000 SEC requests and about 600 price requests (with polite pauses). Later runs reuse the cache. The scanner requests a price only when a price could still decide the outcome, and it asks the bulk prefilter to fail a name only when the provider cap is above $250M (25% margin).

## Outputs (`--out`)

| File | Content |
|---|---|
| `matches.json` / `matches.csv` | Names passing all four rules on verified inputs. Each includes:<br>• price, timestamp and basis<br>• share count and date<br>• cap, FCF, earnings and P/E<br>• the full arithmetic<br>• SEC filing links<br>• NNWC second pass<br>• one-off drivers, with every filing that reports them |
| `held.csv` | Undecided names, with the category and every open input. |
| `coverage.csv` | Every registry venue, with screened yes/no, the reason, and per-venue counts. |
| `entries.csv` | Every name with verified fundamentals, with its **entry-price ceiling** (`price < ceiling` passes rules 2–4) and the binding rule. A discovery run or the UI can flag entrants and re-entries without refetching filings. |
| `run.json`, `scan.json` | Run metadata, and everything above in one file for the UI build step. |

The schema is in `schema/scan-output.schema.json`. A zero-match run writes `matches: []`, never a fallback list.

## Reference result: completed close, 2026-12-07

Two matches. They are reproduced by the snapshot command above. These arithmetic lines are the scanner's own output.

**CPSS, Consumer Portfolio Services (Nasdaq, CIK 889609)**

| | |
|---|---|
| Market cap | 21,850,564 shares (cover page 2026-10-16) × $7.94 = **$173.493M** |
| OCF (TTM) | FY2025 289.001M + 9M2026 284.512M − 9M2025 213.249M = 360.264M |
| Capex (TTM) | 0.709 + 1.368 − 0.644 = 1.433M |
| FCF | **358.831M** > cap (ratio 2.07) |
| Earnings (TTM, NetIncomeLoss) | 19.325M + 18.726M − 14.344M = 23.707M |
| P/E | **7.32** |
| NNWC second pass | −4,502.3M to +324.5M. Unclassified balance sheet, so the range is not decision-useful. |

Filings:
- 10-K 0001683168-26-001856 (filed 2026-03-16): https://www.sec.gov/Archives/edgar/data/889609/000168316826001856/0001683168-26-001856-index.htm
- 10-Q 0001683168-26-008191 (filed 2026-10-30; also the source of the share count): https://www.sec.gov/Archives/edgar/data/889609/000168316826008191/0001683168-26-008191-index.htm

**TOON, Kartoon Studios (NYSE American, CIK 1355848)**

| | |
|---|---|
| Market cap | 62,447,886 shares (cover page 2026-11-16) × $0.435 = **$27.165M** |
| OCF (TTM) | FY2025 −11.406M + 9M2026 29.731M − 9M2025 (−11.787M) = 30.112M |
| Capex (TTM) | 0.141M |
| FCF | **29.971M** > cap (ratio 1.10) |
| Earnings (TTM) | −24.532M + 14.898M − (−19.259M) = 9.625M |
| P/E | **2.82** |
| NNWC second pass | −27.32M to +15.30M |

One-off drivers, shown for review; the filter is unchanged:
- **Legal settlement of $39.238M** (`LitigationSettlementInterest`).
  - First reported in the 6-month period to 2026-06-30, in 10-Q 0001683168-26-006405 (filed 2026-08-14): https://www.sec.gov/Archives/edgar/data/1355848/000168316826006405/0001683168-26-006405-index.htm
  - Repeated for the 9 months to 2026-09-30 in 10-Q 0001683168-26-008777 (filed 2026-11-16): https://www.sec.gov/Archives/edgar/data/1355848/000168316826008777/0001683168-26-008777-index.htm
- **`ProceedsFromLegalSettlements` of $39.200M** in the same filings.
  - FCF less this inflow = 29.971M − 39.200M = **−9.229M**.
  - XBRL does not show which cash-flow section the settlement sits in. Confirm in the filing that it is inside operating activities.
- Other items over the threshold:
  - realized gain on debt securities: 22.19M
  - other non-operating income: 25.09M
  - impairment: 29.14M
  - working-capital changes

Other filing:
- 10-K 0001683168-26-002452 (filed 2026-03-31): https://www.sec.gov/Archives/edgar/data/1355848/000168316826002452/0001683168-26-002452-index.htm

Filing links follow the EDGAR archive pattern for each accession number. The build environment could reach `data.sec.gov` but not `www.sec.gov`, so the index pages themselves were not opened from here.

## Files

| Path | Role |
|---|---|
| `scan.mjs` | Pipeline and CLI (`runScan`, `quoteFrom`). |
| `sources.mjs` | Network sources plus the on-disk cache: Nasdaq Trader directories, SEC ticker file, Nasdaq screener API, SEC companyfacts and submissions, Yahoo chart, ECB FX. |
| `lib/rules.js` | The four rules. Also has the entry ceiling, the re-check at a new price and the quote labels (pure functions; the UI imports these). |
| `lib/universe.js` | Venue registry (U.S. + Europe), directory parsing, security classification, fund/SPAC exclusions. |
| `lib/issuer.js` | SEC facts → rule inputs with arithmetic and filing links. Also the share count, staleness, conflicts, NNWC and one-off drivers. |
| `lib/xbrl.js` | XBRL extraction (TTM methods, NNWC bounds), copied from PR #3 `net-net/lib/xbrl.js`. |
| `lib/output.js`, `lib/util.js` | Output writers and helpers. |
| `schema/scan-output.schema.json` | Output schema. |
| `test/scan.test.mjs`, `test/fixtures/synthetic.mjs` | Synthetic tests. Invented issuers; no network. |

## Not done here

- No deployment. Pushing this branch triggers no workflow, because the repository's workflows have no push triggers. GitHub Pages is not touched.
- European venues are not screened (see Coverage).
- No scheduled discovery job. Run `--mode discover` by hand, or wire it into the private dashboard's own scheduler.
