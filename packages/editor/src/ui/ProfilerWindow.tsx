import { useEffect, useRef, useState } from 'react';
import { Profiler, type ProfilerFrame, type ProfilerSample } from '@rs/core';
import { FrameButtons } from './Frame';
import { Icons } from './icons';

/**
 * Profiler window (Windows ▸ Profiler, Ctrl+7, Macro Shelf ▸ Profiler): records frames while open (Profiler.enabled) — a
 * stacked bar per frame (scripts / physics / render / other) with the 16.7 ms budget line, click a frame to inspect it: its
 * samples as a tree (ms, % of the frame, calls), per component type with Deep, and the frame counters.
 */
const CATS: { name: string; color: string; match: (s: string) => boolean }[] = [
  { name: 'Scripts', color: '#3fd36b', match: (s) => s === 'Start' || s === 'Update' || s === 'LateUpdate' || s === 'FixedUpdate' || s === 'Timers / Tweens' },
  { name: 'Physics', color: '#e5a33a', match: (s) => s === 'Physics' },
  { name: 'Render', color: '#3aa0ff', match: (s) => s === 'Render' },
];
const OTHER = '#8a8a90';

function catTimes(f: ProfilerFrame): number[] {
  const t = CATS.map(() => 0);
  let known = 0;
  for (const s of f.samples) {
    const i = CATS.findIndex((c) => c.match(s.name));
    if (i >= 0) {
      t[i] += s.ms;
      known += s.ms;
    }
  }
  return [...t, Math.max(0, f.ms - known)];
}

export function ProfilerWindow({ onClose }: { onClose: () => void }) {
  const [recording, setRecording] = useState(true);
  const [deep, setDeep] = useState(Profiler.deep);
  const [sel, setSel] = useState<number | null>(null);
  const [, bump] = useState(0);
  const [pos, setPos] = useState({ x: 360, y: 420 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    Profiler.enabled = recording;
    return () => {
      Profiler.enabled = false;
    };
  }, [recording]);
  useEffect(() => {
    Profiler.deep = deep;
  }, [deep]);
  // redraw ~6 times a second while recording
  useEffect(() => {
    const t = setInterval(() => bump((n) => n + 1), 160);
    return () => clearInterval(t);
  }, []);
  const frames = Profiler.frames;
  const shown = frames.slice(-200);
  const frame = sel !== null ? (frames.find((f) => f.index === sel) ?? null) : (frames[frames.length - 1] ?? null);
  // chart
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const w = (cv.width = cv.clientWidth * devicePixelRatio);
    const h = (cv.height = cv.clientHeight * devicePixelRatio);
    const g = cv.getContext('2d')!;
    g.fillStyle = '#18181a';
    g.fillRect(0, 0, w, h);
    const max = Math.max(33.4, ...shown.map((f) => f.ms));
    const y = (ms: number) => h - (ms / max) * (h - 4);
    const bw = w / 200;
    const off = 200 - shown.length; // newest frame at the right
    shown.forEach((f, j) => {
      const i = j + off;
      const times = catTimes(f);
      let acc = 0;
      times.forEach((ms, k) => {
        g.fillStyle = k < CATS.length ? CATS[k].color : OTHER;
        g.fillRect(i * bw, y(acc + ms), Math.max(1, bw - 0.5), y(acc) - y(acc + ms));
        acc += ms;
      });
      if (frame && f.index === frame.index) {
        g.strokeStyle = '#fff';
        g.lineWidth = devicePixelRatio;
        g.strokeRect(i * bw + 0.5, 0.5, Math.max(1, bw - 1), h - 1);
      }
    });
    for (const [ms, label] of [
      [16.67, '60 fps'],
      [33.33, '30 fps'],
    ] as const) {
      g.strokeStyle = 'rgba(255,255,255,0.25)';
      g.setLineDash([4, 4]);
      g.beginPath();
      g.moveTo(0, y(ms));
      g.lineTo(w, y(ms));
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.font = `${10 * devicePixelRatio}px Consolas, monospace`;
      g.fillText(label, 4, y(ms) - 3);
    }
  });
  const pick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width) * 200);
    const f = shown[i - (200 - shown.length)];
    if (f) {
      setSel(f.index);
      setRecording(false);
    }
  };
  const dragWin = (e: React.MouseEvent) => {
    const sx = e.clientX - pos.x;
    const sy = e.clientY - pos.y;
    const mv = (m: MouseEvent) => setPos({ x: Math.max(0, m.clientX - sx), y: Math.max(0, m.clientY - sy) });
    const up = () => (window.removeEventListener('mousemove', mv), window.removeEventListener('mouseup', up));
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  };
  const rows: { s: ProfilerSample; depth: number }[] = [];
  const walk = (list: ProfilerSample[], depth: number) => {
    for (const s of [...list].sort((a, b) => b.ms - a.ms)) {
      rows.push({ s, depth });
      walk(s.children, depth + 1);
    }
  };
  if (frame) walk(frame.samples, 0);
  const avg = shown.length ? shown.reduce((n, f) => n + f.ms, 0) / shown.length : 0;
  return (
    <div className="rs-prof-window rs-frame" style={{ left: pos.x, top: pos.y }}>
      <div className="rs-tabs" onMouseDown={dragWin}>
        <div className="rs-tab active">
          <Icons.Chart size={11} /> Profiler
        </div>
        <span className="rs-grow" />
        <span onMouseDown={(e) => e.stopPropagation()}>
          <FrameButtons help="Frame times (records while open, in edit and play mode). Click a bar to inspect that frame." onClose={onClose} />
        </span>
      </div>
      <div className="rs-anim-bar">
        <button className={`rs-tool rs-rec${recording ? ' active' : ''}`} title={recording ? 'Pause recording' : 'Record'} onClick={() => (setRecording(!recording), setSel(null))}>
          <span className="rs-rec-dot" />
        </button>
        <button className="rs-btn small" onClick={() => (Profiler.clear(), setSel(null))}>
          Clear
        </button>
        <label className="rs-anim-lbl" title="Time every component type's update calls (more overhead)">
          <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} /> Deep
        </label>
        <span className="rs-grow" />
        {CATS.map((c) => (
          <span key={c.name} className="rs-prof-legend">
            <i style={{ background: c.color }} />
            {c.name}
          </span>
        ))}
        <span className="rs-prof-legend">
          <i style={{ background: OTHER }} />
          Other
        </span>
        <span className="rs-anim-time">avg {avg.toFixed(2)} ms</span>
      </div>
      <canvas ref={canvasRef} className="rs-prof-chart" onMouseDown={pick} />
      <div className="rs-prof-body">
        <div className="rs-prof-tree">
          <div className="rs-prof-row head">
            <span>Sample{frame ? ` — frame ${frame.index} (${frame.ms.toFixed(2)} ms)` : ''}</span>
            <span>ms</span>
            <span>%</span>
            <span>calls</span>
          </div>
          {rows.map(({ s, depth }, i) => (
            <div key={i} className="rs-prof-row">
              <span style={{ paddingLeft: 6 + depth * 14 }}>{s.name}</span>
              <span>{s.ms.toFixed(2)}</span>
              <span>{frame && frame.ms > 0 ? ((s.ms / frame.ms) * 100).toFixed(1) : '-'}</span>
              <span>{s.calls}</span>
            </div>
          ))}
        </div>
        <div className="rs-prof-counters">
          {frame
            ? Object.entries(frame.counters).map(([k, v]) => (
                <div key={k}>
                  <span>{k}</span>
                  <b>{Math.round(v)}</b>
                </div>
              ))
            : null}
        </div>
      </div>
    </div>
  );
}
