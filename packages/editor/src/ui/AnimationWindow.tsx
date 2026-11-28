import { useEffect, useRef, useState } from 'react';
import {
  Animation,
  Assets,
  animatableProperties,
  childPathOf,
  evaluateCurve,
  findChildPath,
  isSteppedProperty,
  readProperty,
  sampleClip,
  setKey,
  type AnimClipData,
  type AnimCurve,
  type AnimInterp,
  type GameObject,
} from '@rs/core';
import { editor } from '../editor/Editor';
import { NumberInput } from './fields';
import { FrameButtons } from './Frame';
import { useEditor } from './hooks';
import { Icons } from './icons';
import { showContextMenu, type MenuItem } from './Menu';

/**
 * Animation window (Windows ▸ Animation, Ctrl+6): edits the `.anim.json` clips of the selected object's Animation component
 * (or of its nearest ancestor with one) as a dope sheet — tracks (object path + property) with key diamonds on a timeline,
 * playhead scrubbing, preview playback, record mode (Inspector / gizmo edits become keys at the playhead), events.
 * While previewing, the scene shows the sampled pose (editor.beginScenePreview); closing / stopping restores it. Clip edits are
 * asset undo steps (editor.recordClipUndo) and are written 300 ms after the last change.
 */
interface Props {
  onClose: () => void;
}

const KEY_W = 9;

export function AnimationWindow({ onClose }: Props) {
  useEditor('selection', 'scene', 'inspector', 'files', 'mode');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [zoom, setZoom] = useState(180); // px per second
  const [selKey, setSelKey] = useState<{ c: number; k: number } | null>(null);
  const [pos, setPos] = useState({ x: 320, y: 140 });
  const timeRef = useRef(time);
  timeRef.current = time;

  // target = selected object or its nearest ancestor with an Animation (ids survive scene rebuilds)
  const sel = editor.selectedObjects[0] ?? null;
  let root: GameObject | null = sel;
  while (root && !root.getComponent(Animation)) root = root.parent;
  const target = root ?? sel;
  const anim = target?.getComponent(Animation) ?? null;
  const [clipPath, setClipPath] = useState<string>('');
  const clipChoices = anim ? [...new Set([anim.clip, ...anim.clips].filter(Boolean))] : [];
  const path = clipPath && clipChoices.includes(clipPath) ? clipPath : (anim?.clip ?? '');
  const clip = path ? Assets.getClip(path) : null;
  useEffect(() => {
    if (path && !Assets.getClip(path)) void Assets.loadClip(path).then(() => editor.emit('inspector'));
  }, [path]);
  const targetId = target?.id ?? -1;

  // ---- preview: sample the clip into the scene while previewing / playing / recording
  const want = previewing || playing || recording;
  useEffect(() => {
    if (!want || !clip || targetId < 0 || editor.mode !== 'edit') return;
    editor.beginScenePreview();
    const off = () => {
      setPlaying(false);
      setRecording(false);
      setPreviewing(false);
    };
    window.addEventListener('rs:preview-ended', off);
    return () => window.removeEventListener('rs:preview-ended', off);
  }, [want, !!clip, targetId]);
  useEffect(() => {
    if (!want) editor.endScenePreview();
  }, [want]);
  useEffect(() => () => editor.endScenePreview(), []);
  // values applied by the last sample (record mode compares edits against them)
  const applied = useRef(new Map<string, number>());
  const tracked = (rootGo: GameObject) => {
    const m = new Map<string, number>();
    for (const go of rootGo.selfAndDescendants()) {
      const p = childPathOf(rootGo, go);
      if (p === null) continue;
      for (const prop of animatableProperties(go)) m.set(`${p}|${prop}`, readProperty(go, prop));
    }
    return m;
  };
  const sampleNow = (t: number) => {
    const r = editor.scene.findById(targetId);
    const c = path ? Assets.getClip(path) : null;
    if (!r || !c || !editor.previewLock) return;
    sampleClip(c, r, t);
    applied.current = tracked(r);
    editor.emit('inspector');
  };
  useEffect(() => {
    if (want) sampleNow(time);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, time, path, clip, targetId]);
  // playback loop
  useEffect(() => {
    if (!playing || !clip) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = (now - last) / 1000;
      last = now;
      let t = timeRef.current + dt;
      if (t > clip.length) t = clip.loop ? t % clip.length : clip.length;
      setTime(t);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, clip]);
  // record mode: edits of the previewed objects (Inspector, gizmos) become keys at the playhead
  useEffect(() => {
    if (!recording) return;
    const onEdit = () => {
      const r = editor.scene.findById(targetId);
      const c = path ? Assets.getClip(path) : null;
      if (!r || !c) return;
      const now = tracked(r);
      const changed: [string, string, number][] = [];
      for (const [k, v] of now) {
        const before = applied.current.get(k);
        if (before === undefined || Number.isNaN(v) || Math.abs(before - v) < 1e-5) continue;
        const [p, prop] = k.split('|');
        changed.push([p, prop, v]);
      }
      if (!changed.length) return;
      editor.recordClipUndo('Record Key', path, true);
      for (const [p, prop, v] of changed) {
        let cv = c.curves.find((x) => x.path === p && x.property === prop);
        if (!cv) c.curves.push((cv = { path: p, property: prop, keys: [], interp: isSteppedProperty(findChildPath(r, p), prop) ? 'step' : 'linear' }));
        // a rotation changed through a quaternion also moves the other euler axes: key only the property that changed
        setKey(cv, timeRef.current, v, c.frameRate);
      }
      applied.current = now;
      editor.saveClipSoon(path, c);
    };
    return editor.on('inspector', onEdit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, path, targetId]);

  const edit = (label: string, f: (c: AnimClipData) => void, coalesce = false) => {
    if (!clip || !path) return;
    editor.recordClipUndo(label, path, coalesce);
    f(clip);
    editor.saveClipSoon(path, clip);
    if (editor.previewLock) sampleNow(timeRef.current);
    editor.emit('inspector');
  };
  const snap = (t: number) => (clip ? Math.max(0, Math.min(clip.length, Math.round(t * clip.frameRate) / clip.frameRate)) : t);
  const keyTimes = clip ? [...new Set(clip.curves.flatMap((c) => c.keys.map((k) => k[0])))].sort((a, b) => a - b) : [];
  const jump = (dir: 1 | -1) => {
    const t = dir > 0 ? keyTimes.find((k) => k > time + 1e-6) : [...keyTimes].reverse().find((k) => k < time - 1e-6);
    if (t !== undefined) (setPreviewing(true), setTime(t));
  };
  const valueAt = (c: AnimCurve) => evaluateCurve(c, time, c.interp === 'step');

  const addPropertyMenu = (e: React.MouseEvent) => {
    if (!target || !clip) return;
    const items: MenuItem[] = [];
    for (const go of target.selfAndDescendants()) {
      const p = childPathOf(target, go) ?? '';
      const props = animatableProperties(go).filter((prop) => !clip.curves.some((c) => c.path === p && c.property === prop));
      if (!props.length) continue;
      const groups = new Map<string, string[]>();
      for (const prop of props) {
        const g = prop.startsWith('position') || prop.startsWith('rotation') || prop.startsWith('scale') || prop === 'active' ? 'Transform' : prop.split('.')[0];
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(prop);
      }
      items.push({
        label: p || `${go.name} (self)`,
        submenu: [...groups].map(([g, list]) => ({
          label: g,
          submenu: list.map((prop) => ({
            label: prop,
            action: () =>
              edit('Add Property', (c) => {
                const v = readProperty(go, prop);
                c.curves.push({ path: p, property: prop, keys: [[snap(time), Number.isNaN(v) ? 0 : v]], interp: isSteppedProperty(go, prop) ? 'step' : 'linear' });
              }),
          })),
        })),
      });
    }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    showContextMenu({ clientX: r.left, clientY: r.bottom }, items.length ? items : [{ label: '(nothing left to animate)', disabled: true }]);
  };

  // dragging the title bar moves the window
  const dragWin = (e: React.MouseEvent) => {
    const sx = e.clientX - pos.x;
    const sy = e.clientY - pos.y;
    const mv = (m: MouseEvent) => setPos({ x: Math.max(0, m.clientX - sx), y: Math.max(0, m.clientY - sy) });
    const up = () => (window.removeEventListener('mousemove', mv), window.removeEventListener('mouseup', up));
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  };
  // timeline: click / drag on the ruler scrubs, key diamonds drag in time
  const laneRef = useRef<HTMLDivElement>(null);
  const tAt = (clientX: number) => {
    const r = laneRef.current?.getBoundingClientRect();
    return r ? snap((clientX - r.left + (laneRef.current?.scrollLeft ?? 0)) / zoom) : 0;
  };
  const scrub = (e: React.MouseEvent) => {
    setPreviewing(true);
    setPlaying(false);
    setTime(tAt(e.clientX));
    const mv = (m: MouseEvent) => setTime(tAt(m.clientX));
    const up = () => (window.removeEventListener('mousemove', mv), window.removeEventListener('mouseup', up));
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  };
  const dragKey = (ci: number, ki: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelKey({ c: ci, k: ki });
    if (!clip) return;
    const cv = clip.curves[ci];
    const key = cv.keys[ki];
    let moved = false;
    const mv = (m: MouseEvent) => {
      const t = tAt(m.clientX);
      if (Math.abs(t - key[0]) < 1e-6) return;
      if (!moved) editor.recordClipUndo('Move Key', path, false);
      moved = true;
      key[0] = t;
      cv.keys.sort((a, b) => a[0] - b[0]);
      setSelKey({ c: ci, k: cv.keys.indexOf(key) });
      editor.saveClipSoon(path, clip);
      editor.emit('inspector');
    };
    const up = () => (window.removeEventListener('mousemove', mv), window.removeEventListener('mouseup', up));
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && selKey && clip) {
      e.stopPropagation();
      edit('Delete Key', (c) => c.curves[selKey.c]?.keys.splice(selKey.k, 1));
      setSelKey(null);
    }
    if (e.key === ' ') {
      e.preventDefault();
      setPlaying(!playing);
    }
  };

  const width = clip ? Math.max(300, clip.length * zoom + 40) : 300;
  const ticks: number[] = [];
  if (clip) {
    const step = zoom > 300 ? 1 / clip.frameRate : zoom > 120 ? 0.1 : 0.25;
    for (let t = 0; t <= clip.length + 1e-9; t += step) ticks.push(Math.round(t * 1000) / 1000);
  }
  const frame = clip ? Math.round(time * clip.frameRate) : 0;
  // ruler labels at least 56 px apart
  const labelStep = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10].find((s) => s * zoom >= 56) ?? 10;
  const labelled = (t: number) => Math.abs(t / labelStep - Math.round(t / labelStep)) < 1e-6;
  const name = (c: AnimCurve) => (c.path ? `${c.path} : ${c.property}` : c.property);

  return (
    <div className="rs-anim-window rs-frame" style={{ left: pos.x, top: pos.y }} tabIndex={0} onKeyDown={onKeyDown}>
      <div className="rs-tabs" onMouseDown={dragWin}>
        <div className="rs-tab active">
          <Icons.Play size={11} /> Animation{target ? ` - ${target.name}` : ''}
        </div>
        <span className="rs-grow" />
        <span onMouseDown={(e) => e.stopPropagation()}>
          <FrameButtons help="Dope sheet of the selected object's Animation clips: scrub, preview, record (edits become keys), events" onClose={onClose} />
        </span>
      </div>
      {!target ? (
        <div className="rs-anim-empty">Select a GameObject to animate.</div>
      ) : !anim ? (
        <div className="rs-anim-empty">
          {target.name} has no Animation component.
          <button className="rs-btn small" onClick={() => editor.addComponent(target, 'Animation')}>
            Add Animation
          </button>
        </div>
      ) : (
        <>
          <div className="rs-anim-bar">
            <select
              className="rs-anim-clip"
              value={path}
              title="Clip being edited"
              onChange={(e) => {
                setClipPath(e.target.value);
                setTime(0);
              }}
            >
              {path ? null : <option value="">(no clip)</option>}
              {clipChoices.map((c) => (
                <option key={c} value={c}>
                  {c.slice(c.lastIndexOf('/') + 1).replace(/\.anim\.json$/, '')}
                </option>
              ))}
            </select>
            <button
              className="rs-btn small"
              title="New clip asset in the current Asset Browser folder, assigned to this Animation"
              onClick={async () => {
                setPlaying(false);
                setRecording(false);
                setPreviewing(false);
                editor.endScenePreview();
                const p = await editor.createClip(editor.assetFolder, target.name);
                const a = editor.scene.findById(targetId)?.getComponent(Animation);
                if (!a) return;
                editor.setField(a, a.clip ? 'clips' : 'clip', a.clip ? [...a.clips, p] : p, false);
                setClipPath(p);
              }}
            >
              <Icons.Plus size={10} /> New Clip
            </button>
            <span className="rs-sep" />
            <button className="rs-tool" title="First frame" disabled={!clip} onClick={() => (setPreviewing(true), setTime(0))}>
              <Icons.Back size={13} />
            </button>
            <button className="rs-tool" title="Previous key" disabled={!clip} onClick={() => jump(-1)}>
              <Icons.Chevron size={11} className="rs-flip" />
            </button>
            <button className={`rs-tool${playing ? ' active' : ''}`} title="Preview play / pause (Space)" disabled={!clip} onClick={() => setPlaying(!playing)}>
              {playing ? <Icons.Pause size={13} /> : <Icons.Play size={13} />}
            </button>
            <button className="rs-tool" title="Next key" disabled={!clip} onClick={() => jump(1)}>
              <Icons.Chevron size={11} />
            </button>
            <button className={`rs-tool rs-rec${recording ? ' active' : ''}`} title="Record: edits of the object become keys at the playhead" disabled={!clip} onClick={() => setRecording(!recording)}>
              <span className="rs-rec-dot" />
            </button>
            <button className={`rs-tool${previewing ? ' active' : ''}`} title="Preview the clip in the scene (the scene is restored when it stops)" disabled={!clip} onClick={() => setPreviewing(!previewing)}>
              <Icons.Eye size={13} />
            </button>
            <span className="rs-anim-time" title="Playhead (frame / seconds)">
              {frame} <span className="rs-dim">/ {time.toFixed(2)}s</span>
            </span>
            {clip ? (
              <>
                <label className="rs-anim-lbl">Length</label>
                <NumberInput value={clip.length} step={0.1} min={0.05} onChange={(v) => edit('Clip Length', (c) => (c.length = Math.max(0.05, v)), true)} />
                <label className="rs-anim-lbl">FPS</label>
                <NumberInput value={clip.frameRate} int step={1} min={1} onChange={(v) => edit('Frame Rate', (c) => (c.frameRate = Math.max(1, Math.round(v))), true)} />
                <label className="rs-anim-lbl">
                  <input type="checkbox" checked={clip.loop} onChange={(e) => edit('Loop', (c) => (c.loop = e.target.checked))} /> Loop
                </label>
              </>
            ) : null}
            <span className="rs-grow" />
            <button className="rs-btn small" disabled={!clip} onClick={addPropertyMenu}>
              <Icons.Plus size={10} /> Add Property
            </button>
            <button className="rs-btn small" disabled={!clip} title="Event at the playhead (calls a method of the object's components)" onClick={() => edit('Add Event', (c) => c.events.push({ time: snap(time), method: 'onAnimationEvent' }))}>
              <Icons.Plus size={10} /> Event
            </button>
            <button className="rs-tool" title="Zoom out" onClick={() => setZoom(Math.max(40, zoom / 1.4))}>
              −
            </button>
            <button className="rs-tool" title="Zoom in" onClick={() => setZoom(Math.min(1600, zoom * 1.4))}>
              +
            </button>
          </div>
          {!clip ? (
            <div className="rs-anim-empty">{path ? 'Loading…' : 'Create a clip (New Clip) or assign one to the Animation component.'}</div>
          ) : (
            <div className="rs-anim-body">
              <div className="rs-anim-tracks">
                <div className="rs-anim-track head">Properties</div>
                {clip.curves.map((c, ci) => (
                  <div key={ci} className={`rs-anim-track${selKey?.c === ci ? ' selected' : ''}`} title={name(c)}>
                    <span className="rs-anim-name">{name(c)}</span>
                    <NumberInput
                      value={valueAt(c)}
                      step={0.1}
                      onChange={(v, final) => final && edit('Set Key', (cl) => setKey(cl.curves[ci], snap(time), v, cl.frameRate), true)}
                    />
                    <select className="rs-anim-interp" value={c.interp ?? 'linear'} title="Interpolation" onChange={(e) => edit('Interpolation', (cl) => (cl.curves[ci].interp = e.target.value as AnimInterp))}>
                      <option value="linear">Linear</option>
                      <option value="smooth">Smooth</option>
                      <option value="step">Step</option>
                    </select>
                    <button className="rs-mini" title="Key the current value at the playhead" onClick={() => {
                      const r = editor.scene.findById(targetId);
                      const go = r ? findChildPath(r, c.path) : null;
                      const v = go ? readProperty(go, c.property) : valueAt(c);
                      edit('Add Key', (cl) => setKey(cl.curves[ci], snap(time), Number.isNaN(v) ? valueAt(c) : v, cl.frameRate));
                    }}>
                      ◆
                    </button>
                    <button className="rs-mini" title="Remove the property" onClick={() => edit('Remove Property', (cl) => cl.curves.splice(ci, 1))}>
                      <Icons.Trash size={10} />
                    </button>
                  </div>
                ))}
                {clip.events.length ? <div className="rs-anim-track head">Events</div> : null}
                {clip.events.map((ev, ei) => (
                  <div key={`e${ei}`} className="rs-anim-track event">
                    <span className="rs-anim-evt">{ev.time.toFixed(2)}s</span>
                    <input className="rs-anim-method" value={ev.method} onChange={(e) => edit('Event Method', (c) => (c.events[ei].method = e.target.value), true)} />
                    <input className="rs-anim-arg" placeholder="arg" value={ev.arg ?? ''} onChange={(e) => edit('Event Argument', (c) => (c.events[ei].arg = e.target.value || undefined), true)} />
                    <button className="rs-mini" title="Remove the event" onClick={() => edit('Remove Event', (c) => c.events.splice(ei, 1))}>
                      <Icons.Trash size={10} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="rs-anim-lanes" ref={laneRef} onWheel={(e) => e.ctrlKey && (e.preventDefault(), setZoom(Math.max(40, Math.min(1600, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))))}>
                <div className="rs-anim-inner" style={{ width }}>
                  <div className="rs-anim-ruler" onMouseDown={scrub}>
                    {ticks.map((t) => (
                      <span key={t} className={`rs-anim-tick${Math.abs(t - Math.round(t)) < 1e-6 ? ' major' : ''}`} style={{ left: t * zoom }}>
                        {labelled(t) ? <i>{t}</i> : null}
                      </span>
                    ))}
                    <span className="rs-anim-end" style={{ left: clip.length * zoom }} />
                  </div>
                  {clip.curves.map((c, ci) => (
                    <div key={ci} className={`rs-anim-lane${selKey?.c === ci ? ' selected' : ''}`} onMouseDown={scrub}>
                      {c.keys.map((k, ki) => (
                        <span
                          key={ki}
                          className={`rs-anim-key${selKey?.c === ci && selKey.k === ki ? ' selected' : ''}`}
                          style={{ left: k[0] * zoom - KEY_W / 2 }}
                          title={`${k[0].toFixed(3)}s = ${k[1].toFixed(3)}`}
                          onMouseDown={(e) => dragKey(ci, ki, e)}
                        />
                      ))}
                    </div>
                  ))}
                  {clip.events.length ? <div className="rs-anim-lane head" /> : null}
                  {clip.events.map((ev, ei) => (
                    <div key={`e${ei}`} className="rs-anim-lane event" onMouseDown={scrub}>
                      <span className="rs-anim-event" style={{ left: ev.time * zoom - 4 }} title={`${ev.method}(${ev.arg ?? ''})`} />
                    </div>
                  ))}
                  <div className="rs-anim-playhead" style={{ left: time * zoom }} />
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
