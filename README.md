# Closing Line

A personal betting analyst for the Premier League, La Liga, Bundesliga, Ligue 1 and Champions League. It shows probabilities for results, goals, BTTS, corners and cards, then gives sensible picks, parlays and the fair odds to check against your book.

- **Fair price:** comes from the sharp market (Pinnacle or Betfair odds you enter, margin removed with the power method). The app solves for expected goals that reproduce that price, then prices every market from the same score grid: 1X2, double chance, draw no bet, totals, BTTS, Asian handicap, team goals, clean sheet, winning margin, correct score and bet builders.
- **Model:** used where no sharp price exists. It is a time-weighted Dixon-Coles fit with 70% xG and 30% goals. Promoted teams start from a prior.
- **Honest record:** a walk-forward backtest over 4,209 unseen matches. The model scores log-loss 1.001 and the market 0.980. All results are on the Record page.
- **Tables:** 10,000-run season simulations giving title, top-N and relegation chances, plus fair outright odds.
- **Bets:** a log stored in localStorage. It covers bankroll, ROI, expected profit, closing-line value, auto-settle from results, a daily loss limit and CSV export.

```
node scripts/build.mjs          # download data, tune, backtest, write data/*.json (~10 s)
python3 -m http.server 4900     # serve
node test/e2e.mjs <outdir>      # Playwright desktop + mobile
```
Data: football-data.co.uk (results, xG, closing odds), fixturedownload.com (fixtures). Static site, zero build.

Live: https://attridevv.github.io/closing-line/. Data refreshes twice a day through `.github/workflows/refresh.yml`.
