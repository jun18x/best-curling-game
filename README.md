# FROSTLINE — Aurora Curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/jun18x/best-curling-game/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/jun18x/best-curling-game/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

An original curling game built with vanilla JavaScript and Canvas 2D —
no libraries, no image assets, no network. A top-down pebbled sheet
under aurora ribbons and floodlights: the house, hog and tee lines,
advertising boards and a murmuring crowd.

## The game

Crimson (you) vs Azure (CPU) over **4 ends, 6 stones each**, with the
**hammer** 🔨 passing to the team that did not score. Every delivery
is the real three-part skill: **aim** with the mouse (a dotted
predicted line bends with the curl), pick the **handle** (in-turn or
out-turn), then charge the **weight** on a meter marked GUARD / DRAW /
TAKEOUT. Once the stone is away your two sweepers flank it — wiggle
the mouse or hold SPACE to **sweep**, leaving a frosty brush trail
that stretches the stone and straightens its curl.

Stone physics include late curl as the rock slows, near-elastic
collisions, takeouts, guards, draws, and the hog-line rule (stop
short without touching anything and the stone is removed). The Azure
skip reads the house: it guards, draws to the button, and takes out
your counting stone when it can. On screen throughout: the sheet seen
from above with the house, stones from both teams, the brush trail,
and the end, hammer and score — plus a counting indicator, stones
remaining, end-by-end scoreboard and a results card. Procedural
WebAudio clacks, sweeping hiss and scoring chimes.

## Controls

- **Mouse** — aim
- **Q / E** — curl handle (in-turn / out-turn)
- **Hold SPACE / mouse, release** — charge weight and throw
- **Wiggle mouse / hold SPACE** — sweep while the stone slides
- **Click / ENTER** — start match, play again

## Layout

- `game/` — the playable game as static files (`game/index.html`)
- `game/src/main.js` — sheet geometry, physics, AI skip, renderer,
  HUD, title/results screens
- `main.ts` — hands the game in: copies `game/` and `screenshots/`
  to the output directory and writes `dossier.json`
- `serve.ts` — tiny local server: `node serve.ts`, then open
  http://localhost:8080

## License

MIT — see [LICENSE](LICENSE).
