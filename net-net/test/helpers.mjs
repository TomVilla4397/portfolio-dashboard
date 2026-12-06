// Builders for synthetic SEC companyfacts documents. All companies here are fictional test fixtures.
export function facts(spec, { currency = 'USD' } = {}) {
  const cf = { cik: spec.cik ?? 1, entityName: spec.name ?? 'Fixture Co', facts: {} };
  const add = (qname, f, unit = currency) => {
    const [tax, name] = qname.split(':');
    const u = (((cf.facts[tax] ||= {})[name] ||= { units: {} }).units[unit] ||= []);
    u.push({ form: '10-Q', filed: '2026-11-10', accn: f.accn ?? '0000000001-26-000001', ...f });
  };
  for (const [q, list] of Object.entries(spec.money || {})) for (const f of list) add(q, f);
  for (const [q, list] of Object.entries(spec.shares || {})) for (const f of list) add(q, f, 'shares');
  return cf;
}

// A domestic filer with a clean classified balance sheet at `bs` and TTM built from annual + 9M − prior 9M.
export function domestic({ bs = '2026-09-30', cash = 150e6, ar = 40e6, inv = 20e6, other = 5e6, liab = 10e6, ocfFY = 300e6, ocf9 = 240e6, ocf9p = 230e6,
  capFY = 5e6, cap9 = 3e6, cap9p = 3e6, niFY = 40e6, ni9 = 30e6, ni9p = 30e6, shares = 10e6, sharesAsOf = '2026-11-05', extra = {}, form = '10-Q' } = {}) {
  const inst = v => [{ end: bs, val: v, form }];
  const flow = (fy, n, p) => [
    { start: '2025-01-01', end: '2025-12-31', val: fy, form: '10-K', filed: '2026-03-01', accn: '0000000001-26-000000' },
    { start: '2026-01-01', end: '2026-09-30', val: n, form },
    { start: '2025-01-01', end: '2025-09-30', val: p, form }
  ];
  const assetsCurrent = cash + ar + inv + other;
  return facts({
    money: {
      'us-gaap:CashAndCashEquivalentsAtCarryingValue': inst(cash), 'us-gaap:AccountsReceivableNetCurrent': inst(ar), 'us-gaap:InventoryNet': inst(inv),
      'us-gaap:AssetsCurrent': inst(assetsCurrent), 'us-gaap:Assets': inst(assetsCurrent + 30e6), 'us-gaap:Liabilities': inst(liab),
      'us-gaap:StockholdersEquity': inst(assetsCurrent + 30e6 - liab), 'us-gaap:LiabilitiesAndStockholdersEquity': inst(assetsCurrent + 30e6),
      'us-gaap:NetCashProvidedByUsedInOperatingActivities': flow(ocfFY, ocf9, ocf9p),
      'us-gaap:PaymentsToAcquirePropertyPlantAndEquipment': flow(capFY, cap9, cap9p),
      'us-gaap:NetIncomeLoss': flow(niFY, ni9, ni9p), ...extra
    },
    shares: { 'dei:EntityCommonStockSharesOutstanding': [{ end: sharesAsOf, val: shares, form }] }
  });
}
