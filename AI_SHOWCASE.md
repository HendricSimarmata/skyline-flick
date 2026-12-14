# Best AI-Powered Workflow Story — Skyline Flick

## The setup

- **IDE:** WebStorm 2026.3.1 (30-day trial; hackathon All Products Pack /
  AI Ultimate codes pending by email). The `.idea/` project settings are
  committed in this repo.
- **JetBrains AI:** Junie, used inside WebStorm for a real balance-tuning
  edit (details below).
- **Also in the loop:** Muse (Meta's personal AI agent) was my pair
  programmer for the initial build — scaffolding, game loop, polish,
  automated headless playtests, deployment, and the demo video. I
  playtested every build myself and steered the design and balance.
  This file is honest about that split: Muse built fast, WebStorm +
  Junie is where I took the project over, ran it, tuned it, and shipped
  the tuning change.

## How AI accelerated the build

1. **Scaffolding & game loop** — Muse generated the Vite + React 18 +
   TypeScript + Canvas 2D game: attract screen with ghost-cursor demo,
   countdown, 60-second round, combo multiplier, score screen with
   grades, localStorage leaderboard, WebAudio synth sound. I chose the
   concept, category fit, and balance direction.
2. **Human playtest found the real bug** — in a scaled preview panel,
   clicks registered above the cursor. Automated full-screen tests had
   missed it. Muse fixed it by mapping pointer coordinates through the
   canvas's displayed rectangle and verified with automated clicks at
   several scaled/offset sizes.
3. **Polish pass** — floating score popups, combo milestone flashes,
   golden-hit glow, decoy screen shake, spawn telegraph rings,
   colourblind-safe shape coding, reduced-motion support.
4. **WebStorm session (14 Dec 2026)** — I installed WebStorm 2026.3.1,
   cloned this repo, ran `npm install`, and played the game from
   WebStorm's terminal at localhost:5173. Then I gave Junie one precise
   task:

   > In src/App.tsx, increase the golden orb spawn chance from 7.5% to
   > 8% and update the matching number in README.md's balance section.
   > Explain what you changed.

   Junie finished in about 1 minute 18 seconds: `GOLDEN_RATE` 0.075 →
   0.08 in `src/App.tsx`, the balance comment updated, and the README
   line updated to 8% (~8 per round), with an explanation of each
   change. I reviewed the diff in WebStorm and committed it as
   "Tune golden orb rate to 8% in WebStorm with Junie", then committed
   the `.idea/` settings as IDE evidence.

## What AI got wrong (and how I caught it)

- The first build assumed a full-window canvas, so clicks were offset
  in any scaled embed. I caught it in the first human playtest;
  automated tests at full size never would have.
- Junie honestly reported "tests not run" for the balance edit. That
  was acceptable for a constant + docs change, and the honesty is
  exactly what made the diff easy to trust and review.

## Evidence

- `.idea/` committed in this repo; the Junie tuning commit is in the
  public history.
- Screenshots of the WebStorm session (project open, game running from
  the IDE terminal, Junie task + diff) were captured during the
  session.
- Demo: https://hendricsimarmata.github.io/skyline-flick/

## By the numbers

- Build: two evenings (13–14 Dec 2026), including human playtests.
- Result: a complete booth-ready game — attract screen, 60s loop,
  score screen, offline leaderboard, second-monitor display mode.
