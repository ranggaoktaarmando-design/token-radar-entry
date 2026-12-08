[![Bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/ranggaoktaarmando-design/token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/ranggaoktaarmando-design/token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar — pre-token protocols, priced by the market's own multiples

An entry for make.fun's **Build the best token launch radar** bounty
([token-radar-01](https://make.fun/bounty/token-radar-01)).

The radar reads the sealed DefiLlama snapshot (758 protocols, fetched
2026-11-14), finds every protocol that still records **no token** and is not a
wrapped, staked or bridged product of one that trades, and ranks it by the
value its token launch would carry. It writes a ranked `board.json`, a static
no-network dashboard (board, per-protocol detail, live-token view, model
view), and a dossier for the judge.

## The model — "compmark-2"

A flat TVL multiple pretends a lending market, a DEX and a curator would all
launch at the same fraction of the value they custody. The snapshot itself
disagrees: it carries hundreds of protocols that already have tokens, and
their market-cap-to-TVL ratios are the market's own answer. The model reads
that answer out of the snapshot:

```
implied = TVL x category multiple x growth x seasoning x breadth x 0.85
```

1. **Category multiple** — for each category, the median market cap / TVL of
   its traded protocols in the same snapshot (ratios winsorised to
   [0.01x, 3.00x]), shrunk toward the global median (0.21x) with a prior
   weight of 4 observations, so thin categories lean on the market and deep
   ones speak for themselves. A category with no traded comps takes the
   global median.
2. **Growth** — `1 + clamp(change_7d, -50%, +100%) x 0.35`: a protocol
   launching into rising TVL is worth more than one launching into outflow.
3. **Seasoning** — 0.80x at listing rising to 1.15x at 730 days tokenless:
   longer without a token means more proven product and more accumulated
   users to convert on launch day. Unknown listing date: a neutral 0.95x.
4. **Breadth** — +2% per chain served beyond the first, capped at +10%:
   distribution a launch does not have to buy.
5. **Launch haircut** — a uniform 0.85x: a first-day token usually clears
   below the seasoned comparables it is priced against.

All multipliers are integer milli-units applied one at a time with rounding,
so the arithmetic is exact and every run writes identical bytes. No protocol
name is ever special-cased.

**Who is on the board:** all 40 watchlist protocols, plus every other
pre-token protocol that passes the same product test the watchlist uses (not
an exchange product, not a versioned pool, not a Bridge / Canonical Bridge /
Liquid Staking / Liquid Restaking / Restaked BTC product, not a
wrapped/staked wrapper by name) — 198 rows on this snapshot. Protocols that
already have tokens are never ranked; the dashboard shows 24 of them
separately at the market's own values — they are the comparables the model
prices from.

**Farm plans:** every row carries seven generated steps — wallet setup, the
category's core action, a second qualifying action, a weekly cadence, a hold
period matched to the protocol's age, an official-channels claim check, and a
farm diary with an exit rule — each with a concrete cost and duration derived
from the protocol's category, chains, TVL and age, including the category's
own risk (liquidation, impermanent loss, bridge exposure, unbonding).

## Run it

Requires Node.js 22.18 or later. Standard library only; nothing to install.

```
node main.ts --input <snapshot.json|directory> --output <dir>
```

With no arguments it reads `/input/snapshot.json` and writes `/output`
(the grader's layout); `MAKEFUN_OUTPUT_DIR` stands in for `/output`
outside the container. Outputs: `board.json`, `data.js`, `dashboard/`,
`screenshots/`, `dossier.json`.

## Layout

- `main.ts` — the program: snapshot in, board + dashboard data + dossier out.
- `lib/model.ts` — the value model, board builder and farm-plan generator.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unchanged.
- `dashboard/` — the static page (`index.html`, `app.css`, `app.js`); it
  renders from the generated `data.js` with no network.
- `screenshots/` — the board, a protocol detail view, a filtered view.

## License

MIT — see `LICENSE`.
