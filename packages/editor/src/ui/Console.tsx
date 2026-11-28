import { useEffect, useRef, useState } from 'react';
import { editor } from '../editor/Editor';
import { useEditor } from './hooks';
import { Icons } from './icons';

/**
 * Log output (Debug.log / warn / error, script exceptions). Click a line about an object to select it; multi-line messages
 * (stack traces) show their first line and expand with the arrow; Collapse merges identical messages with a count; search filters.
 */
export function Console() {
  useEditor('log');
  const [show, setShow] = useState({ log: true, warn: true, error: true });
  const [collapse, setCollapse] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const ref = useRef<HTMLDivElement>(null);
  const f = q.trim().toLowerCase();
  let logs = editor.logs.map((l, i) => ({ ...l, i, n: 1 })).filter((l) => show[l.level] && (!f || l.message.toLowerCase().includes(f)));
  if (collapse) {
    const by = new Map<string, (typeof logs)[number]>();
    for (const l of logs) {
      const k = `${l.level}|${l.message}`;
      const have = by.get(k);
      if (have) have.n++;
      else by.set(k, { ...l });
    }
    logs = [...by.values()];
  }
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs.length]);
  const count = (lv: 'log' | 'warn' | 'error') => editor.logs.filter((l) => l.level === lv).length;
  return (
    <div className="rs-panel rs-console">
      <div className="rs-assets-bar">
        <button className="rs-btn small" onClick={() => editor.clearLogs()}>
          Clear
        </button>
        <label className="rs-console-filter" title="Merge identical messages">
          <input type="checkbox" checked={collapse} onChange={(e) => setCollapse(e.target.checked)} /> Collapse
        </label>
        {(['log', 'warn', 'error'] as const).map((lv) => (
          <label key={lv} className={`rs-console-filter ${lv}`}>
            <input type="checkbox" checked={show[lv]} onChange={(e) => setShow({ ...show, [lv]: e.target.checked })} /> {lv} ({count(lv)})
          </label>
        ))}
        <span className="rs-grow" />
        <div className="rs-search rs-console-search">
          <Icons.Search size={12} />
          <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="rs-console-lines" ref={ref}>
        {logs.map((l) => {
          const lines = l.message.split('\n');
          const multi = lines.length > 1;
          const expanded = open.has(l.i);
          return (
            <div key={l.i} className={`rs-log ${l.level}${l.objectId ? ' linked' : ''}`} onClick={() => l.objectId && editor.select([l.objectId])} title={l.objectId ? 'Select the object' : undefined}>
              <span
                className={`rs-arrow${multi ? '' : ' empty'}${expanded ? ' open' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!multi) return;
                  const n = new Set(open);
                  if (n.has(l.i)) n.delete(l.i);
                  else n.add(l.i);
                  setOpen(n);
                }}
              >
                {multi ? <Icons.Chevron size={9} /> : null}
              </span>
              <span className="rs-log-time">{new Date(l.time).toLocaleTimeString()}</span>
              <span className="rs-log-msg">{expanded ? l.message : lines[0]}</span>
              {l.n > 1 ? <span className="rs-log-count">{l.n}</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
