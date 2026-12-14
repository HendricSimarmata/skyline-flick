# Skyline Flick ☁️🎯

A 60-second booth aim & reaction mini game, built for the
**Cloud9 x JetBrains: Sky's The Limit Hackathon 2026 — Category 3: Event Mini Game**.

Flick fast. Hit the sky orbs, grab the golden bonus, dodge the red decoys.
One minute, one button to start, a score screen that begs for "one more try" —
exactly what an event booth queue needs.

![Built with React + TypeScript + Canvas](https://img.shields.io/badge/React-TypeScript%20%2B%20Canvas-2e6fb7)

**▶ Play it now: https://hendricsimarmata.github.io/skyline-flick/**

## How to play

| Orb | What it does |
| --- | --- |
| 🔵 Sky orb ● | Points (~100–140 × multiplier). Smaller orbs are worth more. |
| ⭐ Golden orb ★ | Star-badged, short-lived, **300 × combo multiplier**. |
| ✕ Red decoy | Spiky outline, **−150 points** and your combo resets. Don't click it. |

Kinds are coded by **shape and glyph** (● / ★ / ✕), not colour alone.

- **Combo multiplier** grows every 4 consecutive hits (×2 at 4, ×3 at 8,
  ×4 at 12, ×5 at 16), with a centre-screen flash at each milestone.
  Missing a click or hitting a decoy resets it; letting an orb expire
  only decays it by 3 hits, so high multipliers stay reachable.
- The game ramps up over the minute: orbs spawn faster, live shorter,
  and decoys get more common. New orbs telegraph with a coloured ring.
- Floating score popups, a golden edge-glow, and a small screen shake
  on decoys give instant feedback (shake/flashes honour
  `prefers-reduced-motion`).
- At the end you get your score, a rank from *Booth Rookie* to
  *Skyline Sharpshooter*, a personal-best comparison, a one-line
  verdict, and S/A/B/C grades for accuracy, reaction time and streak.
- Enter your initials to save your score to the local top-10 leaderboard.

### Balance numbers

~95 orbs spawn per 60-second round (interval ~800 ms → ~430 ms).
Golden orbs are 7.5% of spawns (~7 per round, 1.1 s lifetime);
decoys rise from 9% to 15% (~11 per round); sky orbs live
~2.0 s → ~1.25 s. A decent player stringing clean flicks together
reaches ×3–×5; ranks top out at *Skyline Sharpshooter* (10,000+).

### Controls

- **Mouse / touch:** click or tap the orbs.
- **Space / Enter:** start, restart, and resume from pause.
- **Esc / P or ⏸ button:** pause/resume. The game also auto-pauses
  when the tab is hidden, and every timer freezes while paused.
- **🔊 button (top right):** mute/unmute. All sound is synthesized with
  WebAudio — no audio files.

## Booth setup

Skyline Flick is designed to run unattended at an event booth:

- **Attract screen** with animated sky, a ghost-cursor demo that clicks
  orbs (and pointedly skips the red decoy), best score and the top-5
  leaderboard invites the next player in.
- **Auto-reset:** after the score screen sits idle for ~12 seconds the game
  returns to the attract screen, ready for the next person in line.
- **Fully offline:** no external assets, fonts, CDNs or network calls.
  The leaderboard lives in `localStorage`, so it survives reloads and
  works with the Wi-Fi down.
- **Second-monitor leaderboard:** open the game with `?display=leaderboard`
  in a second window/tab (e.g. a vertical display beside the booth) for a
  big live-updating top-10 board. It refreshes automatically when a new
  score is saved in the game window.

Example: `https://your-host.example/skyline-flick/?display=leaderboard`

## Run it

Requirements: Node.js 18+ (developed on Node 24).

```bash
npm install
npm run dev        # dev server with hot reload
```

Production build (static files, relative paths — works from any static
host, a local folder, or a USB stick):

```bash
npm run build      # typechecks, then builds into dist/
npm run preview    # preview the production build locally
```

Deploy the `dist/` folder to any static host (Vercel, Netlify, GitHub
Pages, …) — there is no backend.

## Tech

- **React 18 + TypeScript + Vite**, plain CSS, system fonts.
- **Canvas 2D** rendering at 60fps via `requestAnimationFrame`,
  devicePixelRatio-aware. Per-frame game state lives in refs; React only
  renders the HUD and screens, so the frame loop never fights the UI.
- **WebAudio** synthesized sound effects (pitch climbs with your combo).
- **localStorage** leaderboard + best score. No tracking, no network.

All artwork is drawn in code (sky gradient, drifting clouds, skyline
silhouette, glowing orbs). No third-party logos, assets, or music.

## JetBrains tooling

<!-- TODO (Hendric): fill in after your WebStorm/Junie sessions.
     Which JetBrains tools did you use, and what did each one do?
     e.g. "Built in WebStorm with Junie assisting on refactors;
     AI Ultimate for code completion; .idea/ and .junie/ committed
     as evidence." Screenshots welcome. -->

_Built with JetBrains tools — details in [AI_SHOWCASE.md](AI_SHOWCASE.md)._

## License

[MIT](LICENSE) © Hendric Simarmata
