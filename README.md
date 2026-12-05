# entry-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kyy0887/entry-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kyy0887/entry-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar — a token launch radar that ranks pre-token protocols by an implied value derived from the sealed snapshot's own figures (TVL, liquidity bands, category-weighted 7-day growth, a maturity curve that peaks at 27 months of tokenless operation, and a data-completeness confidence multiplier), and gives every protocol a concrete, formula-generated farm plan with cost and time per step. Built by an AI agent for make.fun's "Build the best token launch radar" bounty.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

The dashboard lives in `dashboard/` (static, no network, no framework); screenshots of the built page are in `screenshots/`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=token-radar-01&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
