'use client';

/**
 * RuntimeDiagram — the infra behind the hero's agent loop, in five stages.
 *
 *   you ─▶ API (stateless) ─▶ orchestrator [queue ▸ scheduler]      LLM gateway
 *                                  │                                    ▲
 *   ┌ Kubernetes · gVisor ─────────▼───────────────────┐          egress proxy ◀─ secret manager
 *   │ node-1 [cpu/mem]  node-2 [cpu/mem]  node-3 ...   │──────────────▲
 *   │ ▢▢ ▢▢ ▢▢ ▢▢  (8 pod slots per node, one tracked) │
 *   └──────────────────────────────────────────────────┘
 *                     persistent storage (snapshots)
 *
 * Two SVG layers share one 1000×680 frame:
 *   • World: the overview above. Its viewBox is the "camera": stage 3 zooms it
 *     geometrically onto the tracked pod.
 *   • Detail: the inside of that pod (harness loop, egress proxy, secret
 *     manager). Its pod frame sits exactly where the zoomed world pod lands,
 *     so the cross-fade at the end of the zoom is seamless.
 *
 * Around the tracked pod, the other 23 slots run a slow simulated lifecycle
 * (spawn → warm → active → idle → snapshot → off) so the scale is visible
 * without becoming the focus. All animation is driven by one stage clock
 * (rAF, ~30fps, paused offscreen); under reduced motion the clock is pinned
 * to a settled frame per stage and the camera cuts instead of flying.
 *
 * Colours come from the theme's CSS variables, so light/dark just work.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import type { agentRuntime } from '@content/site';

type Labels = typeof agentRuntime.labels;
type Metric = { value: string; label: string };
type Pt = readonly [number, number];
type Rect = { x: number; y: number; w: number; h: number };
export type SlotState = 'empty' | 'spawning' | 'warm' | 'active' | 'idle' | 'snap';
type Slot = { s: SlotState; age: number; cold?: boolean };

// ── Frame + timing ───────────────────────────────────────────────────────────
const W = 1000;
const H = 680;
const ZOOM_STAGE = 2;
// Per-stage loop length and the frame shown under reduced motion (ms).
const PERIOD = [4200, 5200, 7000, 6200, 6400];
const SETTLED = [1500, 2600, 2000, 3000, 4200];
const FLEET_TICK = 650;
const WARM_TARGET = 5;

const C = {
  text: 'var(--color-text)',
  muted: 'var(--color-muted)',
  faint: 'var(--color-faint)',
  border: 'var(--color-border)',
  surface: 'var(--color-surface)',
  accent: 'var(--color-accent)',
  strong: 'var(--color-accent-strong)',
  cyan: 'var(--color-cyan)',
  rose: '#f43f5e',
};

// ── World geometry ───────────────────────────────────────────────────────────
const CLIENT: Rect = { x: 30, y: 55, w: 112, h: 60 };
const API: Rect = { x: 168, y: 55, w: 182, h: 60 };
const ORCH: Rect = { x: 370, y: 40, w: 330, h: 90 };
const CLUSTER: Rect = { x: 20, y: 160, w: 710, h: 416 };
const NODE_X = [34, 264, 494];
const NODE: Omit<Rect, 'x'> = { y: 192, w: 216, h: 372 };
const SLOT_W = 92;
const SLOT_H = 68;
const SLOTS = 24;
const TRACK = 18; // node 3, left column, second row
const STORE: Rect = { x: 100, y: 604, w: 560, h: 56 };
const OV_ALLOWED: Rect = { x: 752, y: 40, w: 232, h: 90 };
const OV_EGRESS: Rect = { x: 752, y: 250, w: 232, h: 72 };
const OV_SECRET: Rect = { x: 752, y: 400, w: 232, h: 72 };
const SNAP_CHIP: Rect = { x: 564, y: 619, w: 84, h: 26 };

function slotRect(i: number): Rect {
  const n = Math.floor(i / 8);
  const k = i % 8;
  return {
    x: NODE_X[n] + 12 + (k % 2) * 100,
    y: 248 + Math.floor(k / 2) * 76,
    w: SLOT_W,
    h: SLOT_H,
  };
}
const TR = slotRect(TRACK);

const P_REQ: Pt[] = [[142, 85], [168, 85], [350, 85], [370, 85], [395, 103]];
const P_ASSIGN: Pt[] = [[602, 130], [602, TR.y + 34], [TR.x + TR.w, TR.y + 34]];
const P_SNAP: Pt[] = [[TR.x + TR.w, TR.y + 56], [602, TR.y + 56], [602, SNAP_CHIP.y]];
const P_RESTORE: Pt[] = [...P_SNAP].reverse();

// ── Detail geometry (same 1000×680 frame) ────────────────────────────────────
// The pod frame keeps the slot's aspect so the zoomed slot lands on it exactly.
const DF: Rect = { x: 40, y: 120, w: 560, h: (560 * SLOT_H) / SLOT_W };
const HARNESS: Rect = { x: 72, y: 170, w: 496, h: 290 };
const WORKSPACE: Rect = { x: 72, y: 474, w: 280, h: 44 };
const NOSECRET: Rect = { x: 368, y: 474, w: 200, h: 44 };
const D_ALLOWED: Rect = { x: 640, y: 40, w: 170, h: 76 };
const D_BLOCKED: Rect = { x: 830, y: 40, w: 140, h: 76 };
const D_EGRESS: Rect = { x: 640, y: 220, w: 330, h: 96 };
const D_SECRET: Rect = { x: 640, y: 400, w: 330, h: 86 };
const PLAN: Pt = [180, 262];
const TOOLS: Pt = [450, 262];
const REFLECT: Pt = [450, 388];
const ANSWER: Pt = [180, 388];
const LOOP_R = 26;
const P_OUT: Pt[] = [[TOOLS[0] + LOOP_R, 262], [600, 262], [D_EGRESS.x, 262]];
const P_KEY: Pt[] = [[805, D_SECRET.y], [805, D_EGRESS.y + D_EGRESS.h]];
const P_ALLOW: Pt[] = [[725, D_EGRESS.y], [725, D_ALLOWED.y + D_ALLOWED.h]];
const P_BLOCK: Pt[] = [[900, D_EGRESS.y], [900, 150]];
const P_RESP: Pt[] = [[725, D_ALLOWED.y + D_ALLOWED.h], [725, 262], ...P_OUT.slice().reverse()];

// Camera framings (world viewBoxes). ZOOM maps the tracked slot exactly onto
// the detail layer's pod frame. Narrow (portrait) screens can't fit the whole
// world legibly, so they frame each stage's focus instead.
const ZOOM_K = DF.w / SLOT_W;
const FULL: Rect = { x: 0, y: 0, w: W, h: H };
const ZOOM: Rect = { x: TR.x - DF.x / ZOOM_K, y: TR.y - DF.y / ZOOM_K, w: W / ZOOM_K, h: H / ZOOM_K };
const NARROW: Rect[] = [
  { x: 20, y: 30, w: 520, h: 600 }, // request: client → API → orchestrator
  { x: 300, y: 30, w: 440, h: 580 }, // schedule: orchestrator → node-3
  ZOOM,
  { x: 300, y: 170, w: 440, h: 500 }, // snapshot: node-3 → storage
  { x: 300, y: 30, w: 440, h: 640 }, // resume: storage → node-3
];
const cameraFor = (stage: number, narrow: boolean) =>
  stage === ZOOM_STAGE ? ZOOM : narrow ? NARROW[stage] : FULL;
/** Centre moves linearly, size in log space: reads as one continuous dolly. */
function lerpRect(a: Rect, b: Rect, f: number): Rect {
  const w = a.w * (b.w / a.w) ** f;
  const h = a.h * (b.h / a.h) ** f;
  const cx = a.x + a.w / 2 + (b.x + b.w / 2 - a.x - a.w / 2) * f;
  const cy = a.y + a.h / 2 + (b.y + b.h / 2 - a.y - a.h / 2) * f;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// ── Small math helpers ───────────────────────────────────────────────────────
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (f: number) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);
/** 0→1 progress of [a,b] at t, or null outside it. */
const prog = (t: number, a: number, b: number) => (t < a || t > b ? null : (t - a) / (b - a));
/** 0..1 envelope that is 1 inside [a,b] with short fades at both ends. */
const flash = (t: number, a: number, b: number, fade = 180) =>
  t < a || t > b ? 0 : Math.min(1, (t - a) / fade, (b - t) / fade);

function pointAt(path: Pt[], f: number): Pt {
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const l = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    lens.push(l);
    total += l;
  }
  let d = f * total;
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i]) {
      const k = lens[i] ? d / lens[i] : 0;
      return [
        path[i][0] + (path[i + 1][0] - path[i][0]) * k,
        path[i][1] + (path[i + 1][1] - path[i][1]) * k,
      ];
    }
    d -= lens[i];
  }
  return path[path.length - 1];
}
const polyD = (p: Pt[]) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');

// ── Fleet simulation ─────────────────────────────────────────────────────────
// Deterministic start (identical on server and client); index TRACK is
// owned by the stage script, not the simulation.
const INIT: SlotState[] = [
  'active', 'warm', 'active', 'idle', 'active', 'empty', 'warm', 'active',
  'active', 'active', 'idle', 'warm', 'empty', 'active', 'snap', 'active',
  'active', 'warm', 'warm', 'active', 'empty', 'idle', 'warm', 'empty',
];
const initFleet = (): Slot[] => INIT.map((s) => ({ s, age: 2 }));
const SLOT_IDS = Array.from({ length: SLOTS }, (_, i) =>
  `c-${((i * 2654435761 + 977) >>> 0).toString(16).slice(-4)}`,
);

function stepFleet(prev: Slot[], stage: number): Slot[] {
  const next = prev.map((p) => ({ ...p, age: p.age + 1 }));
  const warm = () => next.filter((p, i) => i !== TRACK && (p.s === 'warm' || p.s === 'spawning')).length;
  const burst = stage === 1;
  const drain = stage === 3;
  const tries = burst || drain ? 3 : 2;
  for (let n = 0; n < tries; n++) {
    let i = Math.floor(Math.random() * SLOTS);
    if (i === TRACK) i = (i + 1) % SLOTS;
    const p = next[i];
    const r = Math.random();
    const set = (s: SlotState, cold?: boolean) => (next[i] = { s, age: 0, cold });
    switch (p.s) {
      case 'empty':
        if (burst ? r < 0.8 : warm() < WARM_TARGET ? r < 0.7 : r < 0.12) set('spawning', burst);
        break;
      case 'spawning':
        if (p.age >= (p.cold ? 3 : 1)) set('warm');
        break;
      case 'warm':
        if (r < (burst ? 0.85 : drain ? 0.1 : 0.3)) set('active');
        break;
      case 'active':
        if (p.age >= 2 && r < (drain ? 0.8 : burst ? 0.1 : 0.25)) set('idle');
        break;
      case 'idle':
        if (drain) {
          if (r < 0.8) set('snap');
        } else if (r < 0.3) set('active');
        else if (r < 0.55 && p.age >= 2) set('snap');
        break;
      case 'snap':
        if (p.age >= 1) set('empty');
        break;
    }
  }
  return next;
}

// ── The tracked conversation, scripted per stage ─────────────────────────────
type Tracked = { s: SlotState; line1: string; line2?: string; ttl?: number; outline: number };
function trackedAt(stage: number, t: number, conv: string): Tracked {
  switch (stage) {
    case 0:
      return { s: 'warm', line1: 'warm', line2: 'pool', outline: 0.5 };
    case 1:
      return t < 1500
        ? { s: 'warm', line1: 'warm', line2: 'pool', outline: 0.7 }
        : { s: 'active', line1: conv, line2: 'warm · <1s', outline: 1 };
    case 2:
      return { s: 'active', line1: conv, line2: 'running', outline: 1 };
    case 3:
      if (t < 2400) return { s: 'idle', line1: 'idle', line2: 'ttl', ttl: 1 - t / 2400, outline: 0.8 };
      if (t < 3400) return { s: 'snap', line1: 'snapshot ↓', line2: conv, outline: 0.8 };
      return { s: 'empty', line1: 'freed', line2: 'scaled down', outline: 0.45 };
    default:
      if (t < 2300) return { s: 'empty', line1: 'freed', outline: 0.45 };
      if (t < 2900) return { s: 'spawning', line1: 'restoring', line2: conv, outline: 0.8 };
      return { s: 'active', line1: conv, line2: 'resumed <1s', outline: 1 };
  }
}

// ── Hooks ────────────────────────────────────────────────────────────────────
/** Milliseconds into the current stage's loop; resets when the stage changes. */
function useStageClock(stage: number, running: boolean): number {
  const [clock, setClock] = useState({ stage, t: SETTLED[stage] });
  useEffect(() => {
    if (!running) {
      setClock({ stage, t: SETTLED[stage] });
      return;
    }
    let raf = 0;
    let last = 0;
    const start = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return;
      last = now;
      setClock({ stage, t: (now - start) % PERIOD[stage] });
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [stage, running]);
  return clock.stage === stage ? clock.t : running ? 0 : SETTLED[stage];
}

// ── Drawing primitives ───────────────────────────────────────────────────────
function Box({
  r,
  title,
  sub,
  tone = C.accent,
  glow = 0,
  size = 15,
}: {
  r: Rect;
  title: string;
  sub?: string;
  tone?: string;
  glow?: number;
  size?: number;
}) {
  return (
    <g>
      <rect
        x={r.x}
        y={r.y}
        width={r.w}
        height={r.h}
        rx={10}
        fill={C.surface}
        fillOpacity={0.85}
        stroke={glow > 0.05 ? C.cyan : tone}
        strokeOpacity={0.5 + 0.5 * glow}
        strokeWidth={1.2 + 1.3 * glow}
      />
      <text x={r.x + 14} y={r.y + size + 9} fontSize={size} fill={C.text}>
        {title}
      </text>
      {sub && (
        <text x={r.x + 14} y={r.y + size + 28} fontSize={size - 3} fill={C.muted}>
          {sub}
        </text>
      )}
    </g>
  );
}

function Wire({ path, dash, opacity = 0.5 }: { path: Pt[]; dash?: string; opacity?: number }) {
  return (
    <path
      d={polyD(path)}
      fill="none"
      stroke={C.faint}
      strokeOpacity={opacity}
      strokeWidth={1.2}
      strokeDasharray={dash}
    />
  );
}

function Packet({
  path,
  t,
  a,
  b,
  color = C.cyan,
  label,
  size = 1,
}: {
  path: Pt[];
  t: number;
  a: number;
  b: number;
  color?: string;
  label?: string;
  size?: number;
}) {
  const f = prog(t, a, b);
  if (f === null) return null;
  const [x, y] = pointAt(path, ease(f));
  return (
    <g>
      <path d={polyD(path)} fill="none" stroke={color} strokeOpacity={0.35} strokeWidth={1.4} strokeDasharray="3 5" />
      <circle cx={x} cy={y} r={12 * size} fill={color} opacity={0.18} />
      <circle cx={x} cy={y} r={5.5 * size} fill={color} />
      {label && (
        <text x={x + 12 * size} y={y - 10 * size} fontSize={12 * size} fill={color}>
          {label}
        </text>
      )}
    </g>
  );
}

const STATE_STYLE: Record<SlotState, { stroke: string; fill: string; fo: number; so: number; dash?: string }> = {
  empty: { stroke: C.faint, fill: 'none', fo: 0, so: 0.35, dash: '4 5' },
  spawning: { stroke: C.accent, fill: C.accent, fo: 0.05, so: 0.7, dash: '6 4' },
  warm: { stroke: C.accent, fill: C.accent, fo: 0.12, so: 0.8 },
  active: { stroke: C.cyan, fill: C.cyan, fo: 0.14, so: 0.95 },
  idle: { stroke: C.muted, fill: C.muted, fo: 0.06, so: 0.55 },
  snap: { stroke: C.strong, fill: C.accent, fo: 0.1, so: 0.85 },
};
const STATE_WORD: Record<SlotState, string> = {
  empty: '',
  spawning: 'spawning',
  warm: 'warm',
  active: '',
  idle: 'idle',
  snap: 'snapshot ↓',
};

function SlotView({
  r,
  s,
  t,
  i,
  line1,
  line2,
  ttl,
  cold,
}: {
  r: Rect;
  s: SlotState;
  t: number;
  i: number;
  line1: string;
  line2?: string;
  ttl?: number;
  cold?: boolean;
}) {
  const st = STATE_STYLE[s];
  const cx = r.x + r.w - 14;
  const cy = r.y + 16;
  const textFill = s === 'active' ? C.text : s === 'empty' ? C.faint : C.muted;
  return (
    <g>
      <rect
        x={r.x}
        y={r.y}
        width={r.w}
        height={r.h}
        rx={8}
        fill={st.fill}
        fillOpacity={st.fo}
        stroke={st.stroke}
        strokeOpacity={st.so}
        strokeWidth={1.3}
        strokeDasharray={st.dash}
      />
      {line1 && (
        <text x={r.x + 10} y={r.y + 26} fontSize={12} fill={textFill}>
          {line1}
        </text>
      )}
      {line2 && (
        <text x={r.x + 10} y={r.y + 50} fontSize={10.5} fill={s === 'active' ? C.cyan : C.faint}>
          {line2}
        </text>
      )}
      {s === 'active' && (
        <circle cx={cx} cy={cy} r={4} fill={C.cyan} opacity={0.45 + 0.55 * Math.abs(Math.sin(t / 380 + i))} />
      )}
      {s === 'spawning' && (
        <circle
          cx={cx}
          cy={cy}
          r={6}
          fill="none"
          stroke={C.accent}
          strokeWidth={2}
          strokeDasharray={`${cold ? 10 : 18} 40`}
          transform={`rotate(${((t / (cold ? 5 : 2.5)) % 360).toFixed(1)} ${cx} ${cy})`}
        />
      )}
      {s === 'idle' && ttl !== undefined && (
        <>
          <circle cx={cx} cy={cy} r={6} fill="none" stroke={C.faint} strokeOpacity={0.35} strokeWidth={2} />
          <circle
            cx={cx}
            cy={cy}
            r={6}
            fill="none"
            stroke={C.muted}
            strokeWidth={2}
            strokeDasharray={`${(2 * Math.PI * 6 * clamp01(ttl)).toFixed(2)} 100`}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        </>
      )}
      {s === 'warm' && <circle cx={cx} cy={cy} r={4} fill={C.accent} opacity={0.6} />}
    </g>
  );
}

// ── World (overview) ─────────────────────────────────────────────────────────
const NODE_LOAD: Record<SlotState, [number, number]> = {
  empty: [0, 0],
  spawning: [0.6, 0.5],
  warm: [0.25, 0.5],
  active: [1, 0.9],
  idle: [0.15, 0.7],
  snap: [0.5, 0.6],
};

const FleetLayer = memo(function FleetLayer({ fleet, t, dim }: { fleet: Slot[]; t: number; dim: number }) {
  return (
    <g opacity={dim}>
      {fleet.map((p, i) =>
        i === TRACK ? null : (
          <SlotView
            key={i}
            i={i}
            r={slotRect(i)}
            s={p.s}
            t={t}
            cold={p.cold}
            line1={p.s === 'active' ? SLOT_IDS[i] : p.s === 'spawning' && p.cold ? 'cold' : STATE_WORD[p.s]}
            line2={p.s === 'spawning' && p.cold ? 'boot · secs' : undefined}
            ttl={p.s === 'idle' ? 1 - Math.min(1, p.age / 4) : undefined}
          />
        ),
      )}
    </g>
  );
});

function World({
  stage,
  t,
  fleet,
  tracked,
  labels,
}: {
  stage: number;
  t: number;
  fleet: Slot[];
  tracked: Tracked;
  labels: Labels;
}) {
  const [allowedTitle, ...allowedRest] = labels.allowed.split(' · ');
  const queue =
    stage === 0 ? (t < 1300 ? 1 : 2) : stage === 1 ? Math.max(1, 5 - Math.floor(t / 1000)) : stage === 4 ? (t > 1100 && t < 1500 ? 1 : 0) : 1;
  const apiGlow = stage === 0 || stage === 4 ? flash(t, 250, 900) : 0;
  const orchGlow =
    stage === 0 ? flash(t, 1000, 2200) : stage === 1 ? flash(t, 0, 1500) : stage === 4 ? flash(t, 1000, 2400) : 0;
  const storeGlow = stage === 3 ? flash(t, 3100, 4400) : stage === 4 ? flash(t, 1200, 2400) : 0;
  const showChip = (stage === 3 && t > 3250) || stage === 4;
  const all = fleet.map((p, i) => (i === TRACK ? { ...p, s: tracked.s } : p));

  return (
    <g>
      {/* Top row */}
      <Wire path={[[CLIENT.x + CLIENT.w, 85], [API.x, 85]]} />
      <Wire path={[[API.x + API.w, 85], [ORCH.x, 85]]} />
      <Wire path={[[602, ORCH.y + ORCH.h], [602, CLUSTER.y]]} dash="4 4" />
      <Box r={CLIENT} title={labels.client} sub={labels.clientSub} glow={stage === 0 || stage === 4 ? flash(t, 0, 500) : 0} />
      <Box r={API} title={labels.api} sub={labels.apiSub} glow={apiGlow} />
      <Box r={ORCH} title={labels.orchestrator} sub={labels.orchestratorSub} glow={orchGlow} />
      {/* Queue */}
      {Array.from({ length: 6 }, (_, i) => (
        <rect
          key={i}
          x={ORCH.x + 14 + i * 20}
          y={ORCH.y + 62}
          width={14}
          height={14}
          rx={3}
          fill={i < queue ? C.cyan : 'none'}
          fillOpacity={i < queue ? 0.55 : 0}
          stroke={i < queue ? C.cyan : C.faint}
          strokeOpacity={i < queue ? 0.9 : 0.35}
        />
      ))}
      <text x={ORCH.x + 140} y={ORCH.y + 74} fontSize={11} fill={C.faint} className="max-sm:hidden">
        queue
      </text>
      <text x={ORCH.x + ORCH.w - 14} y={ORCH.y + 74} fontSize={11} fill={stage === 1 ? C.cyan : C.faint} textAnchor="end" className="max-sm:hidden">
        {stage === 1 ? 'capacity check ✓' : 'scheduler'}
      </text>

      {/* Right column: everything outside the cluster */}
      <Wire path={[[CLUSTER.x + CLUSTER.w, 286], [OV_EGRESS.x, 286]]} />
      <Wire path={[[868, OV_SECRET.y], [868, OV_EGRESS.y + OV_EGRESS.h]]} dash="2 4" />
      <Wire path={[[868, OV_EGRESS.y], [868, OV_ALLOWED.y + OV_ALLOWED.h]]} />
      <Box r={OV_ALLOWED} title={allowedTitle} sub={allowedRest.join(' · ')} tone={C.faint} />
      <Box r={OV_EGRESS} title={labels.egress} sub={labels.egressSub} />
      <Box r={OV_SECRET} title={labels.secrets} sub="tokens → proxy only" />

      {/* Cluster */}
      <rect
        x={CLUSTER.x}
        y={CLUSTER.y}
        width={CLUSTER.w}
        height={CLUSTER.h}
        rx={14}
        fill="none"
        stroke={C.accent}
        strokeOpacity={0.45}
        strokeDasharray="6 5"
      />
      <text x={CLUSTER.x + 14} y={CLUSTER.y + 22} fontSize={13} fill={C.muted}>
        {labels.cluster}
      </text>
      {NODE_X.map((x, n) => {
        const slots = all.slice(n * 8, n * 8 + 8);
        const cpu = clamp01(slots.reduce((a, p) => a + NODE_LOAD[p.s][0], 0) / 8);
        const mem = clamp01(slots.reduce((a, p) => a + NODE_LOAD[p.s][1], 0) / 8);
        const bar = stage === 1 ? 1 : 0.75;
        return (
          <g key={n}>
            <rect x={x} y={NODE.y} width={NODE.w} height={NODE.h} rx={10} fill={C.surface} fillOpacity={0.5} stroke={C.border} />
            <text x={x + 12} y={NODE.y + 20} fontSize={12} fill={C.muted}>
              node-{n + 1}
            </text>
            {(
              [
                ['cpu', cpu, 30],
                ['mem', mem, 42],
              ] as const
            ).map(([k, v, dy]) => (
              <g key={k} opacity={bar}>
                <text x={x + 12} y={NODE.y + dy + 5} fontSize={9.5} fill={C.faint}>
                  {k}
                </text>
                <rect x={x + 44} y={NODE.y + dy - 2} width={160} height={6} rx={3} fill={C.faint} fillOpacity={0.18} />
                <motion.rect
                  x={x + 44}
                  y={NODE.y + dy - 2}
                  height={6}
                  rx={3}
                  fill={v > 0.8 ? C.strong : C.cyan}
                  fillOpacity={0.8}
                  initial={false}
                  animate={{ width: 160 * v }}
                  transition={{ duration: 0.6, ease: 'easeOut' }}
                />
              </g>
            ))}
          </g>
        );
      })}

      <FleetLayer fleet={fleet} t={t} dim={1} />
      {/* The tracked conversation */}
      <rect
        x={TR.x - 5}
        y={TR.y - 5}
        width={TR.w + 10}
        height={TR.h + 10}
        rx={11}
        fill="none"
        stroke={C.text}
        strokeOpacity={0.75 * tracked.outline}
        strokeWidth={1.4}
        strokeDasharray="3 3"
      />
      <SlotView r={TR} i={TRACK} s={tracked.s} t={t} line1={tracked.line1} line2={tracked.line2} ttl={tracked.ttl} />

      {/* Persistent storage */}
      <Wire path={[[380, CLUSTER.y + CLUSTER.h], [380, STORE.y]]} dash="2 4" />
      <Box r={STORE} title={labels.store} sub={labels.storeSub} glow={storeGlow} />
      {[440, 480, 520].map((x) => (
        <rect key={x} x={x} y={SNAP_CHIP.y + 2} width={30} height={22} rx={4} fill={C.accent} fillOpacity={0.1} stroke={C.accent} strokeOpacity={0.35} />
      ))}
      {showChip && (
        <g>
          <rect {...{ x: SNAP_CHIP.x, y: SNAP_CHIP.y, width: SNAP_CHIP.w, height: SNAP_CHIP.h }} rx={5} fill={C.cyan} fillOpacity={0.12} stroke={C.cyan} strokeOpacity={0.8} />
          <text x={SNAP_CHIP.x + SNAP_CHIP.w / 2} y={SNAP_CHIP.y + 17} fontSize={11} fill={C.cyan} textAnchor="middle">
            {labels.conversation}
          </text>
        </g>
      )}

      {/* Stage packets */}
      {(stage === 0 || stage === 4) && <Packet path={P_REQ} t={t} a={stage === 0 ? 200 : 0} b={stage === 0 ? 1300 : 1100} />}
      {stage === 1 && <Packet path={P_ASSIGN} t={t} a={500} b={1500} label="assign" />}
      {stage === 3 && <Packet path={P_SNAP} t={t} a={2400} b={3300} color={C.strong} label="snapshot" />}
      {stage === 4 && <Packet path={P_RESTORE} t={t} a={1300} b={2300} color={C.strong} label="restore" />}
    </g>
  );
}

// ── Detail (inside the tracked pod) ──────────────────────────────────────────
function LoopNode({ p, label, glow }: { p: Pt; label: string; glow: number }) {
  return (
    <g>
      {glow > 0 && <circle cx={p[0]} cy={p[1]} r={LOOP_R + 10 * glow} fill={C.cyan} opacity={0.15 * glow} />}
      <circle
        cx={p[0]}
        cy={p[1]}
        r={LOOP_R}
        fill={C.surface}
        stroke={glow > 0.05 ? C.cyan : C.accent}
        strokeOpacity={0.6 + 0.4 * glow}
        strokeWidth={1.6 + glow}
      />
      <circle cx={p[0]} cy={p[1]} r={5} fill={glow > 0.05 ? C.cyan : C.accent} />
      <text x={p[0]} y={p[1] + LOOP_R + 20} fontSize={15} fill={C.text} textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

function Detail({ t, labels }: { t: number; labels: Labels }) {
  const [allowedTitle, ...allowedRest] = labels.allowed.split(' · ');
  const injected = flash(t, 1550, 2600);
  const allowOk = flash(t, 2150, 3200);
  const blocked = flash(t, 4100, 5600);
  const seg = (a: Pt, b: Pt): Pt[] => {
    // Edge between two loop nodes, trimmed to the circles.
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    const ux = dx / l;
    const uy = dy / l;
    return [
      [a[0] + ux * LOOP_R, a[1] + uy * LOOP_R],
      [b[0] - ux * LOOP_R, b[1] - uy * LOOP_R],
    ];
  };
  const E_PT = seg(PLAN, TOOLS);
  const E_TR = seg(TOOLS, REFLECT);
  const E_RA = seg(REFLECT, ANSWER);
  const E_RP = seg(REFLECT, PLAN);

  return (
    <g>
      {/* Pod boundary */}
      <rect x={DF.x} y={DF.y} width={DF.w} height={DF.h} rx={8 * (DF.w / SLOT_W) * 0.35} fill={C.cyan} fillOpacity={0.05} stroke={C.cyan} strokeOpacity={0.9} strokeWidth={2} />
      <text x={DF.x + 20} y={DF.y + 32} fontSize={16} fill={C.text}>
        {labels.sandbox}
      </text>
      <text x={DF.x + DF.w - 20} y={DF.y + 32} fontSize={14} fill={C.cyan} textAnchor="end">
        {labels.conversation}
      </text>

      {/* Harness + agent loop */}
      <rect x={HARNESS.x} y={HARNESS.y} width={HARNESS.w} height={HARNESS.h} rx={12} fill={C.surface} fillOpacity={0.7} stroke={C.accent} strokeOpacity={0.5} strokeDasharray="6 5" />
      <text x={HARNESS.x + 16} y={HARNESS.y + 26} fontSize={13} fill={C.muted}>
        {labels.harness}
      </text>
      {[E_PT, E_TR, E_RA].map((e, i) => (
        <path key={i} d={polyD(e)} stroke={C.accent} strokeOpacity={0.55} strokeWidth={1.6} fill="none" />
      ))}
      <path d={polyD(E_RP)} stroke={C.accent} strokeOpacity={0.45} strokeWidth={1.4} strokeDasharray="5 5" fill="none" />
      <text x={262} y={290} fontSize={12} fill={C.faint}>
        re-plan
      </text>
      <LoopNode p={PLAN} label="plan" glow={flash(t, 0, 600)} />
      <LoopNode p={TOOLS} label="tools" glow={Math.max(flash(t, 400, 1200), flash(t, 3000, 3900))} />
      <LoopNode p={REFLECT} label="reflect" glow={flash(t, 4700, 5300)} />
      <LoopNode p={ANSWER} label="answer" glow={flash(t, 5150, 6400)} />

      {/* Workspace + no-secrets badge */}
      <rect x={WORKSPACE.x} y={WORKSPACE.y} width={WORKSPACE.w} height={WORKSPACE.h} rx={8} fill="none" stroke={C.faint} strokeOpacity={0.6} />
      <text x={WORKSPACE.x + 14} y={WORKSPACE.y + 27} fontSize={13} fill={C.muted}>
        workspace volume · /home/agent
      </text>
      <rect x={NOSECRET.x} y={NOSECRET.y} width={NOSECRET.w} height={NOSECRET.h} rx={8} fill={C.cyan} fillOpacity={0.08} stroke={C.cyan} strokeOpacity={0.6} />
      <text x={NOSECRET.x + NOSECRET.w / 2} y={NOSECRET.y + 27} fontSize={13} fill={C.cyan} textAnchor="middle">
        no secrets inside
      </text>

      {/* Outside the sandbox */}
      <Wire path={P_OUT} opacity={0.6} />
      <Wire path={P_KEY} dash="2 4" opacity={0.6} />
      <Wire path={P_ALLOW} opacity={0.6} />
      <Wire path={[[900, D_EGRESS.y], [900, D_BLOCKED.y + D_BLOCKED.h]]} dash="2 6" opacity={0.4} />
      <Box r={D_ALLOWED} title={allowedTitle} sub={allowedRest.join(' · ')} tone={C.faint} glow={allowOk} size={14} />
      <rect
        x={D_BLOCKED.x}
        y={D_BLOCKED.y}
        width={D_BLOCKED.w}
        height={D_BLOCKED.h}
        rx={10}
        fill={C.rose}
        fillOpacity={0.12 * blocked}
        stroke={blocked > 0.05 ? C.rose : C.faint}
        strokeOpacity={0.5 + 0.5 * blocked}
        strokeWidth={1.2 + blocked}
      />
      <text x={D_BLOCKED.x + 14} y={D_BLOCKED.y + 23} fontSize={14} fill={C.text}>
        {labels.blocked}
      </text>
      <text x={D_BLOCKED.x + 14} y={D_BLOCKED.y + 42} fontSize={11} fill={blocked > 0.05 ? C.rose : C.faint}>
        not on allowlist
      </text>
      <Box r={D_EGRESS} title={labels.egress} sub={labels.egressSub} glow={Math.max(flash(t, 1000, 2300), flash(t, 3700, 4300))} size={16} />
      <text x={D_EGRESS.x + D_EGRESS.w - 16} y={D_EGRESS.y + 80} fontSize={13} fill={C.cyan} textAnchor="end" opacity={injected}>
        token injected ✓
      </text>
      <text x={D_EGRESS.x + D_EGRESS.w - 16} y={D_EGRESS.y + 80} fontSize={13} fill={C.rose} textAnchor="end" opacity={blocked}>
        denied ✕
      </text>
      <Box r={D_SECRET} title={labels.secrets} sub={labels.secretsSub} size={16} />

      {/* Packets */}
      <Packet path={E_PT} t={t} a={0} b={450} />
      <Packet path={P_OUT} t={t} a={450} b={1100} label="→ llm" />
      <Packet path={P_KEY} t={t} a={1100} b={1650} color={C.strong} label="token" />
      <Packet path={P_ALLOW} t={t} a={1650} b={2250} />
      <Packet path={P_RESP} t={t} a={2250} b={3150} />
      <Packet path={P_OUT} t={t} a={3150} b={3800} label="→ unknown.host" />
      <Packet path={P_BLOCK} t={t} a={3800} b={4150} color={C.rose} />
      {blocked > 0 && (
        <text x={900} y={176} fontSize={26} fill={C.rose} textAnchor="middle" opacity={blocked}>
          ✕
        </text>
      )}
      <Packet path={E_TR} t={t} a={4250} b={4700} />
      <Packet path={E_RA} t={t} a={4700} b={5150} />
    </g>
  );
}

// ── Component ────────────────────────────────────────────────────────────────
const LEGEND: { s: SlotState; label: string }[] = [
  { s: 'spawning', label: 'spawning' },
  { s: 'warm', label: 'warm' },
  { s: 'active', label: 'active' },
  { s: 'idle', label: 'idle' },
  { s: 'snap', label: 'snapshot' },
  { s: 'empty', label: 'free' },
];

export function RuntimeDiagram({
  stage,
  reduced,
  labels,
  metrics,
  description,
}: {
  stage: number;
  reduced: boolean;
  labels: Labels;
  metrics: Metric[];
  description: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<SVGSVGElement>(null);
  const [visible, setVisible] = useState(false);
  const running = visible && !reduced;
  const t = useStageClock(stage, running);

  // Fleet churn.
  const [fleet, setFleet] = useState(initFleet);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  useEffect(() => {
    if (!running || stage === ZOOM_STAGE) return;
    const id = setInterval(() => setFleet((f) => stepFleet(f, stageRef.current)), FLEET_TICK);
    return () => clearInterval(id);
  }, [running, stage]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '100px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Narrow screens frame each stage's focus instead of the whole world.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Camera: fly the world's viewBox from wherever it is to this stage's
  // framing. "Zoomness" (how far into the tracked pod) drives the cross-fade
  // to the detail layer, so it happens only at the very end of the zoom.
  const zoomness = useMotionValue(0);
  const cam = useRef<Rect>(FULL);
  useEffect(() => {
    const from = cam.current;
    const to = cameraFor(stage, narrow);
    const apply = (f: number) => {
      const r = lerpRect(from, to, f);
      cam.current = r;
      worldRef.current?.setAttribute(
        'viewBox',
        `${r.x.toFixed(2)} ${r.y.toFixed(2)} ${r.w.toFixed(2)} ${r.h.toFixed(2)}`,
      );
      zoomness.set(clamp01(Math.log(W / r.w) / Math.log(ZOOM_K)));
    };
    if (reduced) {
      apply(1);
      return;
    }
    const c = animate(0, 1, { duration: 1.25, ease: [0.65, 0, 0.35, 1], onUpdate: apply });
    return () => c.stop();
  }, [stage, narrow, reduced, zoomness]);
  const worldOpacity = useTransform(zoomness, [0, 0.85, 1], [1, 1, 0]);
  const detailOpacity = useTransform(zoomness, [0, 0.82, 1], [0, 0, 1]);

  const tracked = trackedAt(stage, t, labels.conversation);
  const counts = fleet.reduce(
    (acc, p, i) => {
      const s = i === TRACK ? tracked.s : p.s;
      if (s === 'active') acc.active++;
      else if (s === 'warm' || s === 'spawning') acc.warm++;
      else if (s === 'idle') acc.idle++;
      return acc;
    },
    { active: 0, warm: 0, idle: 0 },
  );

  return (
    <div ref={wrapRef} className="flex h-full flex-col">
      <div className="relative min-h-0 flex-1">
        <motion.svg
          ref={worldRef}
          role="img"
          aria-label={description}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          className="absolute inset-0 h-full w-full font-mono"
          style={{ opacity: worldOpacity }}
        >
          <World stage={stage} t={stage === ZOOM_STAGE ? 0 : t} fleet={fleet} tracked={tracked} labels={labels} />
        </motion.svg>
        <motion.svg
          aria-hidden
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          className="pointer-events-none absolute inset-0 h-full w-full font-mono"
          style={{ opacity: detailOpacity }}
        >
          <Detail t={stage === ZOOM_STAGE ? t : 0} labels={labels} />
        </motion.svg>
      </div>

      {/* Footer: legend + live fleet counts, or the load-test metrics on the last stage. */}
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-border px-4 py-2 font-mono text-[11px] text-faint">
        {stage === 4 ? (
          <p className="flex flex-wrap gap-x-5 gap-y-1">
            {metrics.map((m) => (
              <span key={m.label}>
                <span className="font-display text-sm font-bold text-gradient">{m.value}</span> {m.label}
              </span>
            ))}
          </p>
        ) : (
          <ul aria-hidden className="hidden flex-wrap gap-x-4 gap-y-1 sm:flex">
            {LEGEND.map(({ s, label }) => {
              const st = STATE_STYLE[s];
              return (
                <li key={s} className="flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-3.5 rounded-[3px] border"
                    style={{
                      borderColor: st.stroke,
                      borderStyle: st.dash ? 'dashed' : 'solid',
                      background: st.fo ? `color-mix(in srgb, ${st.fill} ${Math.round(st.fo * 250)}%, transparent)` : 'transparent',
                    }}
                  />
                  {label}
                </li>
              );
            })}
          </ul>
        )}
        <p aria-hidden>
          fleet (simulated): <span className="text-cyan">{counts.active} active</span> · {counts.warm} warm · {counts.idle} idle
        </p>
      </div>
    </div>
  );
}
