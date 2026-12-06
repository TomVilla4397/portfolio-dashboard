# Pipeline, data schema and operation

## Flow (`.github/workflows/netnet.yml` → `net-net/scanner/scan.mjs`)
1. **Universe**: Nasdaq Trader `nasdaqlisted.txt` (www, with the ftp host as fallback). A truncated file, one without its `File Creation Time` trailer, is rejected. Each row gets a logged decision (`latest/universe-log.csv`). Duplicate symbols are logged. SEC `company_tickers_exchange.json` maps symbols to CIKs, and issuers are grouped by CIK.
2. **Quotes** (aggregators, candidate generation only):
   - Yahoo v7 quote in batches of 100;
   - Yahoo chart as a price fallback for up to 600 missing symbols;
   - the Nasdaq.com screener as a second market-cap source. It is optional, and its availability is recorded.
3. **Stage-1 triage**: an issuer is not evaluated further only if **every** aggregator cap, across all its classes, is above USD 250m. Its other conditions show `NOT_EVALUATED`.
4. **Fundamentals**: SEC XBRL `companyfacts` per CIK.
   - Fetched at 8 requests/s at most (SEC allows 10/s), with retry, exponential backoff and Retry-After.
   - Trimmed to the concepts used and cached gzip'd in `.cache/netnet` (Actions cache).
   - A CIK is refetched when it appears in the EDGAR daily form index of the last 8 days, or when its cache is older than 7 days. If the index is unavailable, the limit is 20 hours.
5. **FX**: ECB euro reference rates (cross via EUR). Yahoo `XXXUSD=X` is used only for currencies the ECB does not publish. The rate, date and source are stored per issuer.
6. **Evaluate** with `lib/evaluate.js`. Split history (Yahoo chart events) is fetched only for issuers that are not failed or that have a market-cap conflict. They are then re-evaluated.
7. **Publish** with `scanner/store.mjs`:
   - The sanity checks must pass: ≥ 1000 included securities, ≥ 80% of the previous universe, ≥ 70% quote coverage, ≤ 20% SEC fetch failures.
   - `latest/` is replaced atomically, and a gzip'd full snapshot is added under `snapshots/<id>/`.
   - On any failure, or a failed sanity check, **`latest/` is left untouched**. `status.json.lastAttempt` records the error and `history.json` gets a failed entry.

Failed HTTP requests are kept in `meta.fetchFailures` (URLs redacted). A symbol whose SEC request failed is UNRESOLVED with `FUNDAMENTALS_FETCH_FAILED`, never dropped and never zero. A rerun resumes from the cache.

## Schedule and triggers
- `schedule: 40 22 * * 1-5` (UTC) is 17:40 New York in winter and 18:40 in summer: after the 16:00 close either way, and 00:40/01:40 Israel time. The scanner skips exchange holidays (`--skip-if-no-session`) and records the skip.
- **On demand**: Actions → *netnet* → *Run workflow* (`workflow_dispatch`, mode `full` or `quotes`). The dashboard's "הרצת סריקה מלאה" button opens that page. It holds no token, and running the workflow needs a GitHub login with write access to the repository.
- **Pull requests** that touch `net-net/**` run the tests and a full dry-run scan. The output is uploaded as the artifact `netnet-scan-<run id>`. Pull requests never push data and never deploy.

## Storage: `netnet-data` branch (public; market and SEC data only, no holdings)
```
status.json                     { lastAttempt: {at, ok, error?, skipped?, snapshotId?}, lastSuccess: {at, snapshotId, generatedAt, quoteSession} }
history.json                    { runs: [{ at, ok, mode, snapshotId?, error?, counts?, transitions?: [{symbol, from, to}] }] }
latest/meta.json                schema netnet-snapshot/1: snapshotId, generatedAt, scanDate, quoteSession, counts, sources, fetchFailures, limitations
latest/rows.json                { snapshotId, rows: [ per security, see below ] }
latest/details.json             { snapshotId, details: { <issuerKey>: full evaluation incl. components, periods, accessions, sources } }
latest/scan.csv                 rows as CSV
latest/universe-log.csv         every directory row: include, type, reason, flags, cik
snapshots/<id>/scan.json.gz     full snapshot { meta, rows, details } for history
```
Row fields: `symbol, name, type, issuerKey, cik, classes, financialStatus, price, priceTime, quoteSource, capLo, capHi, capBasis (primary|aggregator|conflict_range|null), capAggregator, capAggregatorAlt, earnings, pe, peQuote, fcfLo, fcfHi, nnwcLo, nnwcHi, cond{marketCap,earnings,nnwcPositive,discount,fcf}, status, reason, next{code,text}, outstanding[], bsDate, fcfStart, fcfEnd, earnEnd, latestPeriodEnd, latestFiled, currency, filerType`.
All money is in USD units. `null` means unknown or not evaluated, never zero. A `Lo` ≠ `Hi` pair is a bound, not an exact value.

Counts (`meta.counts`) keep three coverages separate:
- listing (`directoryRows`, `includedSecurities`, `includedIssuers`, `excludedByReason`);
- quotes (`securitiesWithPrice`, `quoteCoverage`);
- financial verification (`evaluatedIssuers`, `secRequested`, `secOk`, `secFetchFailures`).

Status counts are given for issuers and for securities.

## Dashboard (`/net-net/`)
- Static ES modules with no build step, matching the portfolio dashboard.
- Data source order: `?data=<url>`, then `raw.githubusercontent.com/<owner>/<repo>/netnet-data/` on github.io, then the `./data/` copy deployed with the site.
- **Reload snapshot** fetches the latest generated snapshot again. It does not run the scanner. If the reload fails, the snapshot already on screen stays and the failure is shown.
- Position lots live only in `localStorage` (`netnet.lots.v1`), with JSON export and import. They are never uploaded, and they are lost if browser data is cleared, so export a backup.

## Deployment
- `netnet` deploys GitHub Pages from `main` after a scheduled or dispatched run. The site keeps the portfolio dashboard files unchanged and carries the currently published `data/market.json` forward (market data only).
- `cloud/run.mjs` (the existing portfolio workflow, currently disabled) also copies `/net-net/` into its site. Re-enabling it therefore does not remove the section.

## Configuration
- Repository variable `SEC_USER_AGENT` (Settings → Secrets and variables → Actions → Variables): SEC asks automated clients for a descriptive User-Agent with contact details, e.g. `NetNetScanner your-contact@example.com`. Without it a generic agent is sent, and SEC may refuse it.
- `net-net/config/ads-ratios.json`: verified ordinary-per-ADS ratios with source links.
- `net-net/reviews/CIK<n>.json`: primary-source review records (see `reviews/README.md`).

## Local commands
```bash
npm test                                                       # unit + pipeline tests (node:test)
node net-net/test/make-ui-fixture.mjs /tmp/fx                  # SYNTHETIC fixture (fictional companies)
node net-net/scanner/scan.mjs --fixtures /tmp/fx --out /tmp/data --cache /tmp/cache
node net-net/scanner/build-site.mjs --net-net-only --data /tmp/data --out /tmp/site
node net-net/test/browser-check.mjs /tmp/site /tmp/shots       # Playwright, desktop + phone
```
A fixture snapshot carries `meta.fixture = true`, and the dashboard shows a red "synthetic data" banner for it.

## Known coverage gaps
- 6-K interim reports of foreign private issuers are not parsed, so those issuers are at most PROVISIONAL.
- ADS ratios are not in XBRL and need a verified config entry. Until then an ADS issuer's cap is aggregator-based (it can fail but cannot pass).
- Per-class share counts are often dimensional and missing from `companyfacts`. Multi-class issuers get price-bounded caps and conflict checks.
- Footnote facts (restricted-cash detail, related-party balances, securities liquidity, post-balance-sheet offerings) need a manual review record.
- Aggregator-basis cap failures (above 250m) for ADS issuers are not primary-verified. They are labelled `FAIL_MARKET_CAP_AGGREGATOR`.
- Non-SEC filers and new listings without a CIK stay UNRESOLVED.
- No backtest exists. A real point-in-time test would need delisted securities, data-availability dates, transaction costs and look-ahead controls.
