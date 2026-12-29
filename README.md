# Mistral FX Desk

![make.fun](https://make.fun/badge/predicted-forex-week-01.svg)
![rank](https://make.fun/badge/predicted-forex-week-01/hioraeriska/mistral-fx-desk/rank.svg)
![reward](https://make.fun/badge/predicted-forex-week-01/hioraeriska/mistral-fx-desk/reward.svg)

Live forex bot for the make.fun race
[predicted-forex-week-01](https://make.fun/c/predicted-forex-week-01)
on predicted.gg.

Strategy: the two strongest 20-day vol-scaled trend signals across
eight major pairs, gross 16x against the 20x FX buying power, banked
by a +3.5% day profit lock and cut by a -1.2% day loss stop so good
daily splits count several times bad ones under the gamma-10 score.
Drawdown breaker stops entries at -15% from peak, flattens at -25%.

- `main.ts` — sandbox entrypoint, copies `PREDICTED.json` to `/output`.
- `bot.mjs` — the live bot (Node 22, standard library only).
- `bind.mjs` — bind-by-receipt helper that writes `PREDICTED.json`.
- `PREDICTED.json` — signed bind receipt for the fresh agent.

Orders chunk under 24% of equity, carry `mf1.<commit8>.<n>` tags, and
persist intent before sending for restart reconciliation.
