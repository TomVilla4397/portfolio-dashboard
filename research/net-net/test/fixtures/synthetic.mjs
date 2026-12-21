// Synthetic market: invented tickers, CIKs and filings. No real company data, no network.
// Each issuer exercises one path through the screen.
const D = (start, end, val, accn, form, filed) => ({ start, end, val, accn, form, filed });
const I = (end, val, accn, form, filed) => ({ end, val, accn, form, filed });

// TTM via FY2025 + 9M2026 − 9M2025; balance sheet at 2026-09-30; cover shares 2026-11-01.
export function facts({ ocf, capex = 1e6, ni, shares, sharesClasses = null, latestEnd = '2026-09-30', noCapex = false, extra = {}, bs = {} }) {
  const K = '0000000001-26-000001', Q = '0000000001-26-000003';
  const flow = (fy, ytd, pytd) => (latestEnd === '2026-09-30'
    ? [D('2025-01-01', '2025-12-31', fy, K, '10-K', '2026-03-01'), D('2026-01-01', '2026-09-30', ytd, Q, '10-Q', '2026-11-05'), D('2025-01-01', '2025-09-30', pytd, Q, '10-Q', '2026-11-05')]
    : [D('2025-01-01', '2025-12-31', fy, K, '10-K', '2026-03-01')]);
  const split = v => [v, 0.75 * v, 0.75 * v];   // FY, YTD, prior YTD  → TTM = v
  const usd = arr => ({ units: { USD: arr } });
  const g = {
    NetCashProvidedByUsedInOperatingActivities: usd(flow(...split(ocf))),
    NetIncomeLoss: usd(flow(...split(ni))),
    Assets: usd([I(latestEnd, bs.assets ?? 500e6, latestEnd === '2026-09-30' ? Q : K, latestEnd === '2026-09-30' ? '10-Q' : '10-K', latestEnd === '2026-09-30' ? '2026-11-05' : '2026-03-01')]),
    ...(bs.ac === null ? {} : { AssetsCurrent: usd([I(latestEnd, bs.ac ?? 120e6, Q, '10-Q', '2026-11-05')]) }),
    CashAndCashEquivalentsAtCarryingValue: usd([I(latestEnd, bs.cash ?? 80e6, Q, '10-Q', '2026-11-05')]),
    AccountsReceivableNetCurrent: usd([I(latestEnd, bs.ar ?? 20e6, Q, '10-Q', '2026-11-05')]),
    InventoryNet: usd([I(latestEnd, bs.inv ?? 10e6, Q, '10-Q', '2026-11-05')]),
    Liabilities: usd([I(latestEnd, bs.liab ?? 60e6, Q, '10-Q', '2026-11-05')]),
    ...extra
  };
  if (!noCapex) g.PaymentsToAcquirePropertyPlantAndEquipment = usd(flow(...split(capex)));
  const sh = (sharesClasses || [shares]).map(v => I('2026-11-01', v, Q, '10-Q', '2026-11-05'));
  return { cik: 1, facts: { 'us-gaap': g, dei: { EntityCommonStockSharesOutstanding: { units: { shares: sh } } } } };
}

// ticker: [cik, directory code, name, bulk price, bulk cap (USD), snapshot close, discover price, companyfacts, submissions]
export const ISSUERS = {
  PASS: [9001, 'Q', 'Passco Inc. - Common Stock', 5, 50e6, 5, 5.1, facts({ ocf: 61e6, capex: 1e6, ni: 10e6, shares: 10e6 })],
  PEHI: [9002, 'Q', 'Pricey Earnings Corp. - Common Stock', 5, 50e6, 5, 5, facts({ ocf: 61e6, ni: 4e6, shares: 10e6 })],
  FCFLO: [9003, 'N', 'Thin Cash Co. Common Stock', 5, 50e6, 5, 5, facts({ ocf: 41e6, ni: 10e6, shares: 10e6 })],
  LOSS: [9004, 'A', 'Lossmaker Corp. Common Stock', 5, 50e6, 5, 5, facts({ ocf: 61e6, ni: -1e6, shares: 10e6, bs: { liab: 200e6 } })],
  NOCPX: [9005, 'Q', 'No Capex Tag Inc. - Common Stock', 5, 50e6, 5, 5, facts({ ocf: 61e6, ni: 10e6, shares: 10e6, noCapex: true })],
  STALE: [9006, 'Q', 'Late Filer Inc. - Common Stock', 5, 50e6, 5, 5, facts({ ocf: 61e6, ni: 10e6, shares: 10e6, latestEnd: '2025-12-31' })],
  NOCIK: [null, 'Q', 'Unmapped Holdings - Common Stock', 5, 50e6, 5, 5, null],
  NOXBR: [9008, 'N', 'Paper Filer Corp. Common Stock', 5, 50e6, 5, 5, { cik: 9008, facts: {} }],
  FUNDX: [9009, 'N', 'Example Opportunities Corp. Common Stock', 5, 50e6, 5, 5, facts({ ocf: 61e6, ni: 10e6, shares: 10e6 }), { sic: '6726', name: 'EXAMPLE OPPORTUNITIES CORP', entityType: 'other' }],
  BIGCO: [9010, 'Q', 'Bigco Inc. - Common Stock', 90, 900e6, 90, 90, facts({ ocf: 61e6, ni: 10e6, shares: 10e6 })],
  REENT: [9011, 'Q', 'Reentry Inc. - Common Stock', 7, 70e6, 7, 5, facts({ ocf: 61e6, ni: 10e6, shares: 10e6 })],
  SETTL: [9012, 'A', 'Settlement Media Inc. Common Stock', 3, 30e6, 3, 3, facts({ ocf: 41e6, ni: 5e6, shares: 10e6, extra: {
    ProceedsFromLegalSettlements: { units: { USD: [D('2026-01-01', '2026-09-30', 39.2e6, '0000000001-26-000003', '10-Q', '2026-11-05')] } },
    LitigationSettlementInterest: { units: { USD: [D('2026-04-01', '2026-06-30', 39.238e6, '0000000001-26-000002', '10-Q', '2026-08-10'),
      D('2026-01-01', '2026-09-30', 39.238e6, '0000000001-26-000003', '10-Q', '2026-11-05')] } } } })],
  ADSX: [9013, 'Q', 'Overseas Co. - American Depositary Shares', 5, 50e6, 5, 5, facts({ ocf: 61e6, ni: 10e6, shares: 10e6 })],
  // Classic Net-Net that the four-rule screen misses: NCAV 180M vs cap 50M, but FCF 4M and P/E 25.
  NCAVX: [9015, 'A', 'Cash Box Corp. Common Stock', 5, 50e6, 5, 5, facts({ ocf: 5e6, capex: 1e6, ni: 2e6, shares: 10e6, bs: { ac: 200e6, cash: 150e6, ar: 30e6, inv: 10e6, liab: 20e6, assets: 220e6 } })],
  // Lender that passes the four rules on reported OCF − capex, while loan purchases (investing) make lender FCF deeply negative.
  LENDR: [9016, 'A', 'Autoloan Finance Corp. Common Stock', 5, 50e6, 5, 5, facts({ ocf: 301e6, capex: 1e6, ni: 8e6, shares: 10e6,
    bs: { assets: 4800e6, liab: 4500e6, ac: null }, extra: {
      PaymentsToAcquireFinanceReceivables: { units: { USD: [D('2025-01-01', '2025-12-31', 2000e6, 'K', '10-K', '2026-03-01'), D('2026-01-01', '2026-09-30', 1500e6, 'Q', '10-Q', '2026-11-05'), D('2025-01-01', '2025-09-30', 1500e6, 'Q', '10-Q', '2026-11-05')] } },
      ProceedsFromCollectionOfFinanceReceivables: { units: { USD: [D('2025-01-01', '2025-12-31', 1100e6, 'K', '10-K', '2026-03-01'), D('2026-01-01', '2026-09-30', 825e6, 'Q', '10-Q', '2026-11-05'), D('2025-01-01', '2025-09-30', 825e6, 'Q', '10-Q', '2026-11-05')] } } } }),
    { sic: '6153', name: 'AUTOLOAN FINANCE CORP', entityType: 'operating' }],
  CONFL: [9014, 'Q', 'Conflicted Shares Inc. - Common Stock', 5, 120e6, 5, 5, facts({ ocf: 61e6, ni: 10e6, shares: 10e6 })]
};
export const ETF_LINE = 'XETF|Example Index ETF|G|N|N|100|Y|N';
