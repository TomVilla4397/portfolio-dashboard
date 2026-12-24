# Combined Hebrew report

```sh
R=research/net-net/runs/2026-12-10
node research/net-net/report/combined-report.mjs $R/combined/report.he.md research/net-net/report/news.json \
  $R $R/global/tsx $R/global/venture $R/global/euronext $R/global/nordic-israel $R/tase
```

`news.json`: hand-checked notes per stock (key `venue|ticker`, or the ticker for US rows), with the source URL.
The combined CSVs in `runs/<date>/combined/` are the per-run CSVs concatenated with `region` and `group` columns.
