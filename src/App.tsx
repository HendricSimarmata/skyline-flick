import { useCallback, useEffect, useRef, useState } from 'react';
import { sfx, setMuted } from './sound';
import {
  addScore,
  loadBest,
  loadLeaderboard,
  qualifies,
  saveBest,
  type ScoreEntry,
} from './leaderboard';

/*
 * Skyline Flick — 60-second booth aim & reaction game.
 *
 * Rendering model: one full-viewport <canvas> draws the sky, clouds, orbs
 * and particles at 60fps via requestAnimationFrame. React state only holds
 * screen-level data (attract / countdown / playing / score) and the HUD
 * numbers, updated a few times per second — the per-frame game state lives
 * in refs so React never re-renders at frame rate.
 */

type Phase = 'attract' | 'countdown' | 'playing' | 'score';
type OrbKind = 'sky' | 'golden' | 'decoy';

interface Orb {
  id: number;
  kind: OrbKind;
  x: number;
  y: number;
  r: number; // max radius (CSS px)
  bornAt: number;
  lifetime: number; // ms
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornAt: number;
  life: number;
  color: string;
  size: number;
}

interface Ring {
  x: number;
  y: number;
  bornAt: number;
  color: string;
  maxR: number;
  life?: number; // ms; default 380 (hit ring), spawn telegraphs are shorter
}

interface Popup {
  x: number;
  y: number;
  text: string;
  color: string;
  bornAt: number;
  size: number;
}

interface Cloud {
  x: number; // 0..1 of width
  y: number; // 0..1 of height
  scale: number;
  speed: number; // fraction of width per second
  alpha: number;
}

interface Stats {
  hits: number;
  misses: number;
  decoysHit: number;
  goldenHit: number;
  reactions: number[];
  bestStreak: number;
}

const GAME_MS = 60_000;
const SCORE_IDLE_MS = 12_000;

const RANKS: Array<[number, string]> = [
  [0, 'Booth Rookie'],
  [1200, 'Cloud Watcher'],
  [2800, 'Sky Hopper'],
  [4800, 'Orb Hunter'],
  [7200, 'Flick Artist'],
  [10000, 'Skyline Sharpshooter'],
];

/*
 * Balance (documented in README):
 * ~95 orbs spawn per 60s round. Golden 7.5% (~7/round, 1.1s life),
 * decoys 9% -> 15% (~11/round), the rest sky orbs. Multiplier rises
 * every 4-hit streak (x2 at 4 ... x5 at 16) so a decent player who
 * strings a few clean flicks together actually sees x3-x5. An expired
 * orb only decays the combo by 3 instead of wiping it — with several
 * orbs alive at once, full resets made high multipliers near-impossible.
 * Misses and decoys still reset the combo to zero.
 */
const GOLDEN_RATE = 0.075;
const DECOY_RATE_START = 0.09;
const DECOY_RATE_END = 0.15;
const COMBO_PER_MULTIPLIER = 4;
const EXPIRY_COMBO_DECAY = 3;

function multiplierFor(combo: number): number {
  return 1 + Math.min(Math.floor(combo / COMBO_PER_MULTIPLIER), 4);
}

type Grade = 'S' | 'A' | 'B' | 'C';
function gradeAccuracy(v: number): Grade {
  return v >= 90 ? 'S' : v >= 80 ? 'A' : v >= 65 ? 'B' : 'C';
}
function gradeReaction(ms: number): Grade {
  if (ms === 0) return 'C';
  return ms <= 450 ? 'S' : ms <= 600 ? 'A' : ms <= 800 ? 'B' : 'C';
}
function gradeStreak(v: number): Grade {
  return v >= 16 ? 'S' : v >= 12 ? 'A' : v >= 8 ? 'B' : 'C';
}

function verdictFor(accuracy: number, avgReactionMs: number, bestStreak: number, hits: number): string {
  if (hits === 0) return 'The orbs win this round — click the blue ones!';
  if (accuracy >= 90 && avgReactionMs > 0 && avgReactionMs <= 600)
    return 'Surgical flicks. The booth queue is impressed.';
  if (bestStreak >= 16) return 'You rode the combo all the way to ×5. Show-off.';
  if (accuracy >= 85) return 'Clean aim — now chase the golden orbs for the big points.';
  if (avgReactionMs > 0 && avgReactionMs <= 500)
    return 'Lightning hands! A little more care and the decoys stop biting.';
  if (accuracy < 55) return 'Fast and fearless — slow down a touch and dodge the red ✕.';
  if (bestStreak >= 8) return 'Solid streaks. One clean run and ×5 is yours.';
  return 'A respectable flick. One more round to beat it?';
}

function rankFor(score: number): string {
  let title = RANKS[0][1];
  for (const [min, name] of RANKS) if (score >= min) title = name;
  return title;
}

function makeClouds(): Cloud[] {
  return Array.from({ length: 14 }, () => ({
    x: Math.random(),
    y: Math.random() * 0.75,
    scale: 0.35 + Math.random() * 0.85,
    speed: 0.004 + Math.random() * 0.012,
    alpha: 0.18 + Math.random() * 0.38,
  }));
}

const isLeaderboardDisplay =
  new URLSearchParams(window.location.search).get('display') === 'leaderboard';

export default function App() {
  if (isLeaderboardDisplay) return <LeaderboardDisplay />;
  return <Game />;
}

/* ------------------------------------------------------------------ */
/* Second-monitor leaderboard                                          */
/* ------------------------------------------------------------------ */

function LeaderboardDisplay() {
  const [board, setBoard] = useState<ScoreEntry[]>(() => loadLeaderboard());

  // Same browser, second window: localStorage 'storage' events keep this
  // view live while the game window writes new scores. Poll as a fallback
  // (e.g. if the display is a separate tab that missed an event).
  useEffect(() => {
    const refresh = () => setBoard(loadLeaderboard());
    window.addEventListener('storage', refresh);
    const id = window.setInterval(refresh, 2000);
    return () => {
      window.removeEventListener('storage', refresh);
      window.clearInterval(id);
    };
  }, []);

  return (
    <div className="display-board">
      <h1>☁️ SKYLINE FLICK</h1>
      <p className="display-sub">Top flickers of the day — 60 seconds, how high can you score?</p>
      {board.length === 0 ? (
        <p className="display-empty">No scores yet. Be the first name on the board!</p>
      ) : (
        <ol className="display-list">
          {board.map((e, i) => (
            <li key={`${e.date}-${i}`} className={i === 0 ? 'first' : ''}>
              <span className="rank">{i + 1}</span>
              <span className="name">{e.name}</span>
              <span className="meta">
                {e.accuracy}% acc · {e.avgReactionMs} ms
              </span>
              <span className="pts">{e.score.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Game                                                                */
/* ------------------------------------------------------------------ */

function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<Phase>('attract');
  const [count, setCount] = useState(3);
  const [hud, setHud] = useState({ score: 0, combo: 0, timeLeft: GAME_MS });
  const [mutedUi, setMutedUi] = useState(false);
  const [board, setBoard] = useState<ScoreEntry[]>(() => loadLeaderboard());
  const [best, setBest] = useState(() => loadBest());
  const [finalStats, setFinalStats] = useState<{
    score: number;
    accuracy: number;
    avgReactionMs: number;
    bestStreak: number;
    hits: number;
    goldenHit: number;
    prevBest: number;
    isNewBest: boolean;
    verdict: string;
  } | null>(null);
  const [initials, setInitials] = useState('');
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  );
  const [savedRank, setSavedRank] = useState(-1);
  const [canSave, setCanSave] = useState(false);

  // Mutable per-frame state (refs, not React state).
  const g = useRef({
    phase: 'attract' as Phase,
    orbs: [] as Orb[],
    particles: [] as Particle[],
    rings: [] as Ring[],
    popups: [] as Popup[],
    comboFlash: null as { mult: number; bornAt: number } | null,
    edgeGlowAt: 0,
    shakeUntil: 0,
    paused: false,
    pauseStartedAt: 0,
    reducedMotion: false,
    clouds: makeClouds(),
    nextOrbId: 1,
    nextSpawnAt: 0,
    playStartedAt: 0,
    scoreEndsAt: 0,
    score: 0,
    combo: 0,
    stats: { hits: 0, misses: 0, decoysHit: 0, goldenHit: 0, reactions: [], bestStreak: 0 } as Stats,
    w: 0,
    h: 0,
  });

  useEffect(() => {
    g.current.reducedMotion = reducedMotion;
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [reducedMotion]);

  const setPhaseBoth = useCallback((p: Phase) => {
    g.current.phase = p;
    setPhase(p);
  }, []);

  const startCountdown = useCallback(() => {
    const s = g.current;
    s.orbs = [];
    s.particles = [];
    s.rings = [];
    s.popups = [];
    s.comboFlash = null;
    s.edgeGlowAt = 0;
    s.shakeUntil = 0;
    s.paused = false;
    setPaused(false);
    s.score = 0;
    s.combo = 0;
    s.stats = { hits: 0, misses: 0, decoysHit: 0, goldenHit: 0, reactions: [], bestStreak: 0 };
    setHud({ score: 0, combo: 0, timeLeft: GAME_MS });
    setFinalStats(null);
    setSavedRank(-1);
    setInitials('');
    setPhaseBoth('countdown');
    setCount(3);
    sfx.count(false);
  }, [setPhaseBoth]);

  const finishGame = useCallback(() => {
    const s = g.current;
    s.orbs = [];
    const st = s.stats;
    const shots = st.hits + st.misses + st.decoysHit;
    const accuracy = shots === 0 ? 0 : Math.round((st.hits / shots) * 100);
    const avgReactionMs =
      st.reactions.length === 0
        ? 0
        : Math.round(st.reactions.reduce((a, b) => a + b, 0) / st.reactions.length);
    const prevBest = loadBest();
    setFinalStats({
      score: s.score,
      accuracy,
      avgReactionMs,
      bestStreak: st.bestStreak,
      hits: st.hits,
      goldenHit: st.goldenHit,
      prevBest,
      isNewBest: s.score > 0 && s.score > prevBest,
      verdict: verdictFor(accuracy, avgReactionMs, st.bestStreak, st.hits),
    });
    setCanSave(qualifies(s.score));
    saveBest(s.score);
    setBest(loadBest());
    s.scoreEndsAt = performance.now() + SCORE_IDLE_MS;
    setPhaseBoth('score');
    sfx.end();
  }, [setPhaseBoth]);

  // Pause: freeze every gameplay timestamp; on resume, shift them all by
  // the paused duration so orbs/timers/juice continue exactly where they
  // stopped. Works for Esc/P, the pause button, and tab-hidden auto-pause.
  const setPausedBoth = useCallback((next: boolean) => {
    const s = g.current;
    if (s.paused === next) return;
    if (next) {
      if (s.phase !== 'playing' && s.phase !== 'countdown') return;
      s.paused = true;
      s.pauseStartedAt = performance.now();
    } else {
      const delta = performance.now() - s.pauseStartedAt;
      s.paused = false;
      s.playStartedAt += delta;
      s.nextSpawnAt += delta;
      for (const o of s.orbs) o.bornAt += delta;
      for (const pt of s.particles) pt.bornAt += delta;
      for (const r of s.rings) r.bornAt += delta;
      for (const pp of s.popups) pp.bornAt += delta;
      if (s.comboFlash) s.comboFlash.bornAt += delta;
      if (s.edgeGlowAt) s.edgeGlowAt += delta;
      if (s.shakeUntil) s.shakeUntil += delta;
    }
    setPaused(next);
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) setPausedBoth(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [setPausedBoth]);

  // Countdown ticker.
  useEffect(() => {
    if (phase !== 'countdown' || paused) return;
    if (count === 0) {
      const s = g.current;
      s.playStartedAt = performance.now();
      s.nextSpawnAt = s.playStartedAt;
      setPhaseBoth('playing');
      return;
    }
    const id = window.setTimeout(() => {
      const next = count - 1;
      setCount(next);
      sfx.count(next === 0);
    }, 750);
    return () => window.clearTimeout(id);
  }, [phase, count, paused, setPhaseBoth]);

  // Score screen auto-returns to attract (booth reset), unless the player
  // is typing their initials.
  useEffect(() => {
    if (phase !== 'score') return;
    const id = window.setInterval(() => {
      const typing = document.activeElement?.tagName === 'INPUT';
      if (!typing && performance.now() > g.current.scoreEndsAt) {
        setBoard(loadLeaderboard());
        setPhaseBoth('attract');
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [phase, setPhaseBoth]);

  // Test-only debug hook, enabled solely with ?debug=1 (used by headless
  // pointer-mapping verification; absent in normal play).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('debug') !== '1') return;
    const w = window as unknown as Record<string, unknown>;
    w.__skylineDebug = {
      state: () => ({
        phase: g.current.phase,
        w: g.current.w,
        h: g.current.h,
        score: g.current.score,
        combo: g.current.combo,
        multiplier: multiplierFor(g.current.combo),
        paused: g.current.paused,
        popups: g.current.popups.length,
        stats: { ...g.current.stats },
        orbs: g.current.orbs.map((o) => ({ ...o })),
      }),
    };
    return () => {
      delete w.__skylineDebug;
    };
  }, []);

  // Keyboard: Space / Enter starts and restarts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        setPausedBoth(!g.current.paused);
        return;
      }
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      if (g.current.paused) {
        setPausedBoth(false);
        return;
      }
      const p = g.current.phase;
      if (p === 'attract' || p === 'score') startCountdown();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [startCountdown, setPausedBoth]);

  /* ---------------------------- gameplay ---------------------------- */

  const spawnOrb = useCallback((now: number) => {
    const s = g.current;
    const elapsed = now - s.playStartedAt;
    const t = Math.min(elapsed / GAME_MS, 1); // 0 → 1 difficulty ramp
    const roll = Math.random();
    const decoyRate = DECOY_RATE_START + t * (DECOY_RATE_END - DECOY_RATE_START);
    const kind: OrbKind = roll < GOLDEN_RATE ? 'golden' : roll < GOLDEN_RATE + decoyRate ? 'decoy' : 'sky';
    const baseR = Math.min(s.w, s.h) * 0.055;
    const r =
      kind === 'golden' ? baseR * 0.75 : baseR * (0.8 + Math.random() * 0.55 - t * 0.15);
    const margin = r + 12;
    const hudClear = 110; // keep targets below the HUD bar
    s.orbs.push({
      id: s.nextOrbId++,
      kind,
      x: margin + Math.random() * Math.max(1, s.w - margin * 2),
      y: hudClear + margin + Math.random() * Math.max(1, s.h - hudClear - margin * 2),
      r: Math.max(26, r),
      bornAt: now,
      lifetime:
        kind === 'golden' ? 1100 : 2000 - t * 750 + Math.random() * 300,
    });
    // Spawn telegraph: a brief expanding ring in the orb's colour so the
    // player's eye is drawn to the new target before it fully pops in.
    const spawned = s.orbs[s.orbs.length - 1];
    s.rings.push({
      x: spawned.x,
      y: spawned.y,
      bornAt: now,
      color: kind === 'golden' ? '#ffd34d' : kind === 'decoy' ? '#ff5a5a' : '#7fd4ff',
      maxR: spawned.r * 1.7,
      life: 320,
    });
    // Spawn interval shrinks from ~800ms to ~430ms over the minute.
    s.nextSpawnAt = now + (800 - t * 370) * (0.75 + Math.random() * 0.5);
  }, []);

  const burst = useCallback((x: number, y: number, color: string, n = 16) => {
    const s = g.current;
    const now = performance.now();
    for (let i = 0; i < n; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 260;
      s.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        bornAt: now,
        life: 450 + Math.random() * 350,
        color,
        size: 2 + Math.random() * 4,
      });
    }
    s.rings.push({ x, y, bornAt: now, color, maxR: 64 });
  }, []);

  const handlePointer = useCallback(
    (clientX: number, clientY: number) => {
      const s = g.current;
      // Map viewport (client) coordinates into game coordinates through the
      // canvas's *displayed* rect. The preview panel / an embedding page may
      // scale or offset the canvas (CSS transform, letterboxing, zoom), so
      // clientX/clientY are NOT game coordinates in general. Scaling by
      // logicalSize / rectSize makes hit detection exact at any display
      // size or aspect, for mouse and touch alike (pointer events unify
      // both). Fall back to raw client coords only if layout is unavailable.
      const canvas = canvasRef.current;
      if (canvas && s.w > 0 && s.h > 0) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          clientX = ((clientX - rect.left) / rect.width) * s.w;
          clientY = ((clientY - rect.top) / rect.height) * s.h;
        }
      }
      if (s.phase === 'attract' || s.phase === 'score') {
        // On the score screen, clicks on the panel (buttons/input) are
        // handled by React; canvas clicks restart. The panel stops
        // propagation, so reaching here means "play again".
        startCountdown();
        return;
      }
      if (s.phase !== 'playing' || s.paused) return;

      const now = performance.now();
      // Topmost orb first (last spawned drawn last).
      for (let i = s.orbs.length - 1; i >= 0; i--) {
        const orb = s.orbs[i];
        const age = now - orb.bornAt;
        const scale = orbScale(age, orb.lifetime);
        const dx = clientX - orb.x;
        const dy = clientY - orb.y;
        if (dx * dx + dy * dy <= (orb.r * scale + 6) ** 2) {
          s.orbs.splice(i, 1);
          if (orb.kind === 'decoy') {
            s.stats.decoysHit++;
            s.combo = 0;
            s.score = Math.max(0, s.score - 150);
            burst(orb.x, orb.y, '#ff5a5a', 12);
            s.popups.push({ x: orb.x, y: orb.y - orb.r, text: '−150', color: '#ff8a80', bornAt: now, size: 34 });
            if (!s.reducedMotion) s.shakeUntil = now + 260;
            sfx.decoy();
          } else {
            const prevMult = multiplierFor(s.combo);
            s.combo++;
            s.stats.hits++;
            s.stats.bestStreak = Math.max(s.stats.bestStreak, s.combo);
            s.stats.reactions.push(age);
            const multiplier = multiplierFor(s.combo); // x1..x5
            let points: number;
            if (orb.kind === 'golden') {
              s.stats.goldenHit++;
              points = 300 * multiplier;
              burst(orb.x, orb.y, '#ffd34d', 26);
              if (!s.reducedMotion) s.edgeGlowAt = now;
              sfx.golden();
            } else {
              // Smaller orbs are worth more: reward precision.
              const sizeBonus = Math.round((1 - orb.r / (Math.min(s.w, s.h) * 0.08)) * 40);
              points = (100 + Math.max(0, sizeBonus)) * multiplier;
              burst(orb.x, orb.y, '#7fd4ff', 16);
              sfx.hit(s.combo);
            }
            s.score += points;
            s.popups.push({
              x: orb.x,
              y: orb.y - orb.r,
              text: `+${points}`,
              color: orb.kind === 'golden' ? '#ffd34d' : '#b3e5fc',
              bornAt: now,
              size: orb.kind === 'golden' ? 44 : 30 + multiplier * 3,
            });
            if (multiplier > prevMult && !s.reducedMotion) {
              s.comboFlash = { mult: multiplier, bornAt: now };
            }
          }
          setHud((h) => ({ ...h, score: s.score, combo: s.combo }));
          return;
        }
      }
      // Clicked empty sky.
      s.stats.misses++;
      s.combo = 0;
      burst(clientX, clientY, 'rgba(255,255,255,0.7)', 5);
      sfx.miss();
      setHud((h) => ({ ...h, combo: 0 }));
    },
    [burst, startCountdown],
  );

  /* ------------------------- render loop ---------------------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const s = g.current;
    let raf = 0;
    let lastHudAt = 0;
    let lastFrameAt = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      // Logical game size = the canvas's layout size (clientWidth/Height),
      // NOT window.innerWidth/Height: when embedded in a preview panel the
      // canvas may not fill the window, and assuming it does shifts every
      // orb away from where clicks land. clientWidth is also unaffected by
      // ancestor CSS transforms, unlike getBoundingClientRect — the pointer
      // handler bridges the two via the rect ratio.
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      if (w === s.w && h === s.h && canvas.width > 0) return;
      s.w = w;
      s.h = h;
      canvas.width = Math.round(s.w * dpr);
      canvas.height = Math.round(s.h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - lastFrameAt) / 1000, 0.05);
      lastFrameAt = now;
      if (s.paused) {
        // Frozen frame: draw the scene as it was when paused.
        drawScene(ctx, s, s.pauseStartedAt, 0);
        return;
      }
      drawScene(ctx, s, now, dt);

      if (s.phase === 'playing') {
        if (now >= s.nextSpawnAt && s.orbs.length < 7) spawnOrb(now);
        // Expire orbs; an expired sky/golden orb decays the combo by a
        // few hits (full reset made x4/x5 near-impossible with several
        // orbs alive at once). Misses and decoys still reset it fully.
        for (let i = s.orbs.length - 1; i >= 0; i--) {
          const orb = s.orbs[i];
          if (now - orb.bornAt > orb.lifetime) {
            s.orbs.splice(i, 1);
            if (orb.kind !== 'decoy' && s.combo > 0) {
              s.combo = Math.max(0, s.combo - EXPIRY_COMBO_DECAY);
              setHud((h) => ({ ...h, combo: s.combo }));
            }
          }
        }
        const timeLeft = GAME_MS - (now - s.playStartedAt);
        if (timeLeft <= 0) {
          finishGame();
        } else if (now - lastHudAt > 100) {
          lastHudAt = now;
          setHud({ score: s.score, combo: s.combo, timeLeft });
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      observer?.disconnect();
    };
  }, [finishGame, spawnOrb]);

  /* ------------------------------ UI -------------------------------- */

  const saveInitials = () => {
    if (!finalStats || savedRank !== -1) return;
    const name = (initials.trim().toUpperCase() || 'YOU').slice(0, 10);
    const { board: updated, rank } = addScore({
      name,
      score: finalStats.score,
      accuracy: finalStats.accuracy,
      avgReactionMs: finalStats.avgReactionMs,
      date: new Date().toISOString(),
    });
    setBoard(updated);
    setSavedRank(rank);
    g.current.scoreEndsAt = performance.now() + SCORE_IDLE_MS;
  };

  const toggleMute = () => {
    const next = !mutedUi;
    setMutedUi(next);
    setMuted(next);
  };

  const timePct = Math.max(0, (hud.timeLeft / GAME_MS) * 100);
  const multiplier = multiplierFor(hud.combo);

  return (
    <div
      className="game-root"
      onPointerDown={(e) => handlePointer(e.clientX, e.clientY)}
    >
      <canvas ref={canvasRef} className="game-canvas" />

      {(phase === 'playing' || phase === 'countdown') && !paused && (
        <button
          className="pause-btn"
          aria-label="Pause"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setPausedBoth(true)}
        >
          ⏸
        </button>
      )}
      <button
        className="mute-btn"
        aria-label={mutedUi ? 'Unmute' : 'Mute'}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={toggleMute}
      >
        {mutedUi ? '🔇' : '🔊'}
      </button>

      {(phase === 'playing' || phase === 'countdown') && (
        <div className="hud">
          <div className="hud-score">
            <span className="hud-label">SCORE</span>
            <span className="hud-value">{hud.score.toLocaleString()}</span>
          </div>
          <div className="hud-time">
            <div
              className={`time-bar ${hud.timeLeft < 10_000 ? 'danger' : ''}`}
              style={{ width: `${timePct}%` }}
            />
            <span className="time-text">{Math.ceil(hud.timeLeft / 1000)}s</span>
          </div>
          <div className="hud-combo">
            <span className="hud-label">COMBO</span>
            <span className="hud-value">
              {hud.combo > 1 ? `${hud.combo} · ×${multiplier}` : '—'}
            </span>
          </div>
        </div>
      )}

      {phase === 'attract' && (
        <div className="overlay attract">
          <h1 className="title">SKYLINE&nbsp;FLICK</h1>
          <p className="tagline">60 seconds. Flick fast. Hit the sky orbs, dodge the red.</p>
          <div className="legend" aria-label="How to play">
            <span><i className="dot sky">●</i> Click — points</span>
            <span><i className="dot golden">★</i> Golden — big bonus</span>
            <span><i className="dot decoy">✕</i> Red — avoid, −150!</span>
          </div>
          <p className="start-prompt pulse">Click anywhere or press SPACE to start</p>
          {best > 0 && <p className="best">Best score on this machine: {best.toLocaleString()}</p>}
          {board.length > 0 && (
            <div className="mini-board">
              <h2>🏆 Top flickers</h2>
              <ol>
                {board.slice(0, 5).map((e, i) => (
                  <li key={`${e.date}-${i}`}>
                    <span>{i + 1}. {e.name}</span>
                    <span>{e.score.toLocaleString()}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {phase === 'countdown' && (
        <div className="overlay countdown">
          <span key={count} className="count-num">{count === 0 ? 'GO!' : count}</span>
        </div>
      )}

      {paused && (
        <div className="overlay paused-overlay">
          <div className="score-panel pause-panel" onPointerDown={(e) => e.stopPropagation()}>
            <p className="rank-title">Paused</p>
            <p className="pause-hint">Take a breath. The orbs wait for no one — except now.</p>
            <button className="play-again" onClick={() => setPausedBoth(false)}>
              ▶ Resume (Esc)
            </button>
          </div>
        </div>
      )}

      {phase === 'score' && finalStats && (
        <div className="overlay">
          <div className="score-panel" onPointerDown={(e) => e.stopPropagation()}>
            <p className="rank-title">{rankFor(finalStats.score)}</p>
            <p className="final-score">{finalStats.score.toLocaleString()}</p>
            {finalStats.isNewBest ? (
              <p className="new-best">
                🎉 New personal best!
                {finalStats.prevBest > 0 && <> (was {finalStats.prevBest.toLocaleString()})</>}
              </p>
            ) : (
              finalStats.prevBest > 0 && (
                <p className="best-line">
                  Personal best: {finalStats.prevBest.toLocaleString()}
                  {finalStats.score < finalStats.prevBest &&
                    <> — {(finalStats.prevBest - finalStats.score).toLocaleString()} to beat it</>}
                </p>
              )
            )}
            <p className="verdict">{finalStats.verdict}</p>
            <div className="stat-grid">
              <div>
                <span>{finalStats.accuracy}% <em className={`grade g-${gradeAccuracy(finalStats.accuracy)}`}>{gradeAccuracy(finalStats.accuracy)}</em></span>
                <label>Accuracy</label>
              </div>
              <div>
                <span>{finalStats.avgReactionMs} ms <em className={`grade g-${gradeReaction(finalStats.avgReactionMs)}`}>{gradeReaction(finalStats.avgReactionMs)}</em></span>
                <label>Avg reaction</label>
              </div>
              <div>
                <span>{finalStats.bestStreak} <em className={`grade g-${gradeStreak(finalStats.bestStreak)}`}>{gradeStreak(finalStats.bestStreak)}</em></span>
                <label>Best streak</label>
              </div>
              <div><span>{finalStats.hits}</span><label>Orbs hit</label></div>
            </div>
            {canSave && savedRank === -1 && (
              <div className="initials-row">
                <input
                  value={initials}
                  maxLength={10}
                  placeholder="ABC"
                  aria-label="Your initials for the leaderboard"
                  onChange={(e) => setInitials(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveInitials();
                  }}
                />
                <button onClick={saveInitials}>Save to leaderboard</button>
              </div>
            )}
            {savedRank > 0 && <p className="saved">🏆 You're #{savedRank} on the board!</p>}
            <button className="play-again" onClick={startCountdown}>
              Play again (Space)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Canvas drawing                                                      */
/* ------------------------------------------------------------------ */

function orbScale(age: number, lifetime: number): number {
  const t = Math.min(age / lifetime, 1);
  if (t < 0.15) return 0.3 + (t / 0.15) * 0.7; // pop in
  if (t > 0.75) return 1 - ((t - 0.75) / 0.25) * 0.55; // shrink away
  return 1;
}

type GameState = {
  phase: Phase;
  orbs: Orb[];
  particles: Particle[];
  rings: Ring[];
  popups: Popup[];
  comboFlash: { mult: number; bornAt: number } | null;
  edgeGlowAt: number;
  shakeUntil: number;
  reducedMotion: boolean;
  clouds: Cloud[];
  w: number;
  h: number;
};

function drawScene(ctx: CanvasRenderingContext2D, s: GameState, now: number, dt: number) {
  const { w, h } = s;
  // Decoy screen shake (disabled under prefers-reduced-motion).
  ctx.save();
  if (!s.reducedMotion && now < s.shakeUntil) {
    const k = (s.shakeUntil - now) / 260;
    const mag = 9 * k;
    ctx.translate((Math.random() - 0.5) * 2 * mag, (Math.random() - 0.5) * 2 * mag);
  }
  // Sky gradient: dawn at the top to bright horizon.
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#1b3a6b');
  grad.addColorStop(0.45, '#2e6fb7');
  grad.addColorStop(0.8, '#7ec3ee');
  grad.addColorStop(1, '#cdeffd');
  ctx.fillStyle = grad;
  ctx.fillRect(-24, -24, w + 48, h + 48);

  // Sun glow, top right.
  const sun = ctx.createRadialGradient(w * 0.86, h * 0.14, 10, w * 0.86, h * 0.14, h * 0.45);
  sun.addColorStop(0, 'rgba(255,236,170,0.85)');
  sun.addColorStop(0.25, 'rgba(255,220,130,0.35)');
  sun.addColorStop(1, 'rgba(255,220,130,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Drifting clouds.
  for (const cloud of s.clouds) {
    cloud.x += cloud.speed * dt;
    if (cloud.x > 1.25) {
      cloud.x = -0.25;
      cloud.y = Math.random() * 0.75;
    }
    drawCloud(ctx, cloud.x * w, cloud.y * h, cloud.scale * Math.min(w, h) * 0.09, cloud.alpha);
  }

  // Distant skyline silhouette along the bottom.
  drawSkyline(ctx, w, h);

  // Orbs. Attract mode runs a ghost-cursor demo along the bottom: a
  // cursor glides to an orb and "clicks" it, teaching the game with no
  // text. It skips the red decoy, modelling what to avoid.
  if (s.phase === 'attract') {
    drawAttractDemo(ctx, s, now);
  } else {
    for (const orb of s.orbs) {
      const age = now - orb.bornAt;
      const scale = orbScale(age, orb.lifetime);
      const fade = age / orb.lifetime > 0.8 ? 1 - (age / orb.lifetime - 0.8) / 0.2 : 1;
      drawOrb(ctx, orb.x, orb.y, orb.r * scale, orb.kind, fade, now);
    }
  }

  // Hit rings.
  s.rings = s.rings.filter((ring) => now - ring.bornAt < (ring.life ?? 380));
  for (const ring of s.rings) {
    // rAF timestamp can precede a pointer handler's performance.now().
    const t = Math.max(0, (now - ring.bornAt) / (ring.life ?? 380));
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, ring.maxR * t, 0, Math.PI * 2);
    ctx.strokeStyle = ring.color;
    ctx.globalAlpha = (1 - t) * 0.8;
    ctx.lineWidth = 4 * (1 - t) + 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Particles.
  s.particles = s.particles.filter((p) => now - p.bornAt < p.life);
  for (const p of s.particles) {
    const t = (now - p.bornAt) / 1000;
    const x = p.x + p.vx * t;
    const y = p.y + p.vy * t + 320 * t * t; // gravity
    ctx.globalAlpha = 1 - (now - p.bornAt) / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(x, y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Floating score popups: rise and fade from the hit point.
  s.popups = s.popups.filter((pp) => now - pp.bornAt < 900);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const pp of s.popups) {
    const t = Math.max(0, (now - pp.bornAt) / 900);
    const rise = s.reducedMotion ? 18 * t : 64 * (1 - (1 - t) * (1 - t));
    ctx.globalAlpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
    ctx.font = `900 ${pp.size}px system-ui, sans-serif`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(6, 32, 66, 0.75)';
    ctx.strokeText(pp.text, pp.x, pp.y - rise);
    ctx.fillStyle = pp.color;
    ctx.fillText(pp.text, pp.x, pp.y - rise);
  }
  ctx.globalAlpha = 1;

  ctx.restore(); // end shake transform

  // Golden-hit screen-edge glow pulse (screen space, not shaken).
  if (!s.reducedMotion && s.edgeGlowAt && now - s.edgeGlowAt < 650) {
    const t = Math.max(0, (now - s.edgeGlowAt) / 650);
    const alpha = Math.sin(t * Math.PI) * 0.55;
    const edge = Math.min(w, h) * 0.16;
    const mk = (x0: number, y0: number, x1: number, y1: number) => {
      const gr = ctx.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, `rgba(255, 205, 60, ${alpha})`);
      gr.addColorStop(1, 'rgba(255, 205, 60, 0)');
      return gr;
    };
    ctx.fillStyle = mk(0, 0, 0, edge); ctx.fillRect(0, 0, w, edge);
    ctx.fillStyle = mk(0, h, 0, h - edge); ctx.fillRect(0, h - edge, w, edge);
    ctx.fillStyle = mk(0, 0, edge, 0); ctx.fillRect(0, 0, edge, h);
    ctx.fillStyle = mk(w, 0, w - edge, 0); ctx.fillRect(w - edge, 0, edge, h);
  }

  // Combo milestone flash, centre screen, brief.
  if (!s.reducedMotion && s.comboFlash && now - s.comboFlash.bornAt < 750) {
    const t = Math.max(0, (now - s.comboFlash.bornAt) / 750);
    const scale = t < 0.25 ? 0.6 + (t / 0.25) * 0.55 : 1.15 - (t - 0.25) * 0.2;
    ctx.save();
    ctx.globalAlpha = t < 0.6 ? 0.95 : 0.95 * (1 - (t - 0.6) / 0.4);
    ctx.translate(w / 2, h * 0.34);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `1000 ${Math.min(w, h) * 0.11}px system-ui, sans-serif`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(6, 32, 66, 0.8)';
    const label = `COMBO ×${s.comboFlash.mult}`;
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = '#ffd34d';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }
}

/* Ghost-cursor attract demo: five orbs along the bottom (sky, sky,
 * golden, sky, decoy). Every 1.7s the cursor glides to the next
 * clickable orb and clicks it (+popup, ring, orb pops); it never
 * clicks the decoy. Under reduced motion the cursor parks still. */
function drawAttractDemo(ctx: CanvasRenderingContext2D, s: GameState, now: number) {
  const { w, h } = s;
  const kinds: OrbKind[] = ['sky', 'sky', 'golden', 'sky', 'decoy'];
  const r = Math.min(w, h) * 0.038;
  const pos = kinds.map((_, i) => ({
    x: w * (0.14 + i * 0.18),
    y: h * 0.9 + Math.sin(now / 700 + i * 1.7) * (s.reducedMotion ? 0 : 10),
  }));
  const clickable = [0, 1, 2, 3];
  const CYCLE = 1700;
  const cycleIdx = Math.floor(now / CYCLE) % clickable.length;
  const targetIdx = clickable[cycleIdx];
  const prevIdx = clickable[(cycleIdx + clickable.length - 1) % clickable.length];
  const ct = (now % CYCLE) / CYCLE; // 0..1 within this click cycle
  const CLICK_AT = 0.62;

  for (let i = 0; i < kinds.length; i++) {
    let scale = 1;
    let alpha = 1;
    if (i === targetIdx && ct >= CLICK_AT) {
      const pt = (ct - CLICK_AT) / (1 - CLICK_AT);
      scale = 1 + Math.sin(Math.min(pt * 1.6, 1) * Math.PI) * 0.35;
      alpha = pt > 0.55 ? Math.max(0.25, 1 - (pt - 0.55)) : 1;
    }
    drawOrb(ctx, pos[i].x, pos[i].y, r * scale, kinds[i], alpha, now);
  }

  // Click ring + popup right after the ghost click.
  if (ct >= CLICK_AT) {
    const pt = (ct - CLICK_AT) / (1 - CLICK_AT);
    const tp = pos[targetIdx];
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, r * (0.6 + pt * 1.5), 0, Math.PI * 2);
    ctx.strokeStyle = kinds[targetIdx] === 'golden' ? '#ffd34d' : '#b3e5fc';
    ctx.globalAlpha = (1 - pt) * 0.9;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = `900 ${Math.round(r * 0.85)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(6, 32, 66, 0.75)';
    const label = kinds[targetIdx] === 'golden' ? '+300' : '+100';
    const py = tp.y - r - 14 - pt * 40;
    ctx.globalAlpha = 1 - pt * 0.7;
    ctx.strokeText(label, tp.x, py);
    ctx.fillStyle = kinds[targetIdx] === 'golden' ? '#ffd34d' : '#b3e5fc';
    ctx.fillText(label, tp.x, py);
    ctx.globalAlpha = 1;
  }

  // Ghost cursor: eases from previous orb to target, dips on click.
  let cx: number, cy: number;
  if (s.reducedMotion) {
    cx = pos[2].x + r * 0.5;
    cy = pos[2].y + r * 0.5;
  } else {
    const travel = Math.min(ct / CLICK_AT, 1);
    const ease = travel * travel * (3 - 2 * travel);
    cx = pos[prevIdx].x + (pos[targetIdx].x - pos[prevIdx].x) * ease + r * 0.35;
    cy = pos[prevIdx].y + (pos[targetIdx].y - pos[prevIdx].y) * ease + r * 0.35;
    if (ct >= CLICK_AT && ct < CLICK_AT + 0.1) { cx += 3; cy += 3; }
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(4, 24, 52, 0.65)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  ctx.beginPath();
  const cs = Math.max(20, r * 0.85);
  ctx.moveTo(0, 0);
  ctx.lineTo(0, cs);
  ctx.lineTo(cs * 0.32, cs * 0.78);
  ctx.lineTo(cs * 0.52, cs * 1.18);
  ctx.lineTo(cs * 0.68, cs * 1.1);
  ctx.lineTo(cs * 0.48, cs * 0.72);
  ctx.lineTo(cs * 0.82, cs * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(10, 40, 80, 0.9)';
  ctx.stroke();
  ctx.restore();
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.7, r * 0.62, 0, 0, Math.PI * 2);
  ctx.ellipse(x - r * 0.9, y + r * 0.18, r * 0.95, r * 0.45, 0, 0, Math.PI * 2);
  ctx.ellipse(x + r * 0.95, y + r * 0.15, r * 1.05, r * 0.5, 0, 0, Math.PI * 2);
  ctx.ellipse(x + r * 0.1, y - r * 0.35, r * 1.0, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Deterministic pseudo-random skyline (same every frame, no flicker).
function drawSkyline(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const base = h;
  const maxH = h * 0.16;
  let seed = 42;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  ctx.fillStyle = 'rgba(18, 38, 74, 0.55)';
  let x = -10;
  while (x < w + 10) {
    const bw = 34 + rand() * 70;
    const bh = maxH * (0.35 + rand() * 0.65);
    ctx.fillRect(x, base - bh, bw, bh);
    if (rand() > 0.6) ctx.fillRect(x + bw * 0.42, base - bh - 14, 3, 14); // antenna
    // Lit windows.
    ctx.fillStyle = 'rgba(255, 224, 150, 0.5)';
    for (let wy = base - bh + 8; wy < base - 10; wy += 13) {
      for (let wx = x + 6; wx < x + bw - 6; wx += 11) {
        if (rand() > 0.55) ctx.fillRect(wx, wy, 4, 6);
      }
    }
    ctx.fillStyle = 'rgba(18, 38, 74, 0.55)';
    x += bw + 4 + rand() * 18;
  }
}

function starPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outer: number,
  inner: number,
  points: number,
  rotation: number,
) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 === 0 ? outer : inner;
    const a = rotation + (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  kind: OrbKind,
  alpha: number,
  now: number,
) {
  if (r <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const colors =
    kind === 'golden'
      ? { core: '#fff3c4', mid: '#ffd34d', edge: '#e89b00', glow: 'rgba(255, 205, 60, 0.55)' }
      : kind === 'decoy'
        ? { core: '#ffd9d9', mid: '#ff5a5a', edge: '#b71c1c', glow: 'rgba(255, 70, 70, 0.45)' }
        : { core: '#e8f8ff', mid: '#4fc3f7', edge: '#1565c0', glow: 'rgba(90, 190, 255, 0.5)' };

  // Glow halo (pulses gently so targets read from across a booth).
  const pulse = 1 + Math.sin(now / 180 + x) * 0.08;
  const glow = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 1.9 * pulse);
  glow.addColorStop(0, colors.glow);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.9 * pulse, 0, Math.PI * 2);
  ctx.fill();

  // Body. Shape codes the kind too (colourblind-safe): golden sits on a
  // star badge, decoy wears a spiky outline, sky is a plain circle.
  const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  body.addColorStop(0, colors.core);
  body.addColorStop(0.55, colors.mid);
  body.addColorStop(1, colors.edge);
  ctx.fillStyle = body;
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  if (kind === 'golden') {
    starPath(ctx, x, y, r * 1.28, r * 0.92, 5, now / 1400);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'decoy') {
    starPath(ctx, x, y, r * 1.22, r * 0.88, 12, 0);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Inner ring + glyph so kind is readable by shape, not colour alone.
  ctx.beginPath();
  ctx.arc(x, y, r * 0.58, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = Math.max(1.5, r * 0.05);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${r * 0.85}px system-ui, sans-serif`;
  ctx.fillText(kind === 'golden' ? '★' : kind === 'decoy' ? '✕' : '●', x, y + r * 0.04);

  ctx.restore();
}
