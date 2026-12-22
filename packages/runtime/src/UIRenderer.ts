import {
  EventSystem,
  Input,
  Assets,
  Texture2D,
  Types,
  UI,
  UIButton,
  UIComponent,
  UIDropdown,
  UIImage,
  UIInputField,
  UILayoutGroup,
  UIPanel,
  UIScrollView,
  UISlider,
  UIText,
  UIToggle,
  type Color3,
  type GameObject,
  type Scene,
  type UIAnchor,
} from '@rs/core';

/**
 * DOM renderer of the in-game UI components (core components/ui.ts), mirrored every frame like the 3D backend: one absolutely
 * positioned element per GameObject with UI components, nested like the GameObjects, inside a root laid out at the reference
 * resolution (`UI.referenceHeight` tall, as wide as the view's aspect) and CSS-scaled to the view. One GameObject = one element:
 * its first UI component gives the layout; a Panel / Image fills it, a Text writes in it, a Button is clickable, controls
 * (Slider, Toggle, InputField, Dropdown) are real DOM controls, a ScrollView clips + scrolls its children, a LayoutGroup places
 * its UI children (their rectangles are computed when the parent is laid out: objects come parents first).
 */
interface Entry {
  el: HTMLDivElement;
  text: HTMLSpanElement;
  gen: number;
  parent: HTMLElement | null;
  control: { kind: string; el: HTMLElement; parts: Record<string, HTMLElement> } | null;
}

const css = (c: Color3, a = 1) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;

/** Anchor → fractions of the parent rectangle (x from the left, y from the top). */
function anchorOf(a: UIAnchor): [number, number] {
  switch (a) {
    case 'TopLeft':
      return [0, 0];
    case 'Top':
      return [0.5, 0];
    case 'TopRight':
      return [1, 0];
    case 'Left':
      return [0, 0.5];
    case 'Right':
      return [1, 0.5];
    case 'BottomLeft':
      return [0, 1];
    case 'Bottom':
      return [0.5, 1];
    case 'BottomRight':
      return [1, 1];
    default:
      return [0.5, 0.5];
  }
}

export interface UIRendererOptions {
  /** Buttons react (play mode); otherwise clicks pick objects (`onPick`, editor). */
  interactive: () => boolean;
  onPick?: (go: GameObject, additive: boolean) => void;
  /** Outline the picked / selected objects (editor). */
  isSelected?: (go: GameObject) => boolean;
}

interface Rect {
  left: number;
  top: number;
  w: number;
  h: number;
}

const firstUI = (go: GameObject) => go.components.find((c): c is UIComponent => c instanceof UIComponent) ?? null;
const STYLE_ID = 'rs-ui-style';
/** Control looks (one style element per document; the classes are scoped to the UI root). */
const STYLE = `
.rs-ui-root input, .rs-ui-root select { font: inherit; box-sizing: border-box; outline: none; }
.rs-ui-root input.rs-ui-slider { -webkit-appearance: none; appearance: none; width: 100%; height: 100%; margin: 0; background: transparent; cursor: pointer; }
.rs-ui-root input.rs-ui-slider::-webkit-slider-runnable-track { height: 6px; border-radius: 999px; background: linear-gradient(90deg, var(--fill) 0 var(--p), var(--track) var(--p) 100%); }
.rs-ui-root input.rs-ui-slider::-webkit-slider-thumb { -webkit-appearance: none; width: var(--th); height: var(--th); margin-top: calc((6px - var(--th)) / 2); border-radius: 50%; background: var(--handle); box-shadow: 0 1px 3px rgba(0,0,0,.6); }
.rs-ui-root input.rs-ui-slider::-moz-range-track { height: 6px; border-radius: 999px; background: var(--track); }
.rs-ui-root input.rs-ui-slider::-moz-range-progress { height: 6px; border-radius: 999px; background: var(--fill); }
.rs-ui-root input.rs-ui-slider::-moz-range-thumb { width: var(--th); height: var(--th); border: none; border-radius: 50%; background: var(--handle); }
.rs-ui-toggle { display: flex; align-items: center; gap: 8px; width: 100%; height: 100%; cursor: pointer; }
.rs-ui-box { flex: none; border-radius: 4px; border: 2px solid rgba(255,255,255,.65); box-sizing: border-box; display: flex; align-items: center; justify-content: center; }
.rs-ui-check { width: 55%; height: 55%; border-radius: 2px; }
.rs-ui-input, .rs-ui-select { width: 100%; height: 100%; border: 1px solid rgba(0,0,0,.35); border-radius: 4px; padding: 0 8px; }
.rs-ui-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.rs-ui-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,.35); border-radius: 4px; }
`;

/** The renderer whose hit test EventSystem uses (the last one created). */
let hitOwner: UIRenderer | null = null;

export class UIRenderer {
  readonly root: HTMLDivElement;
  private readonly entries = new Map<GameObject, Entry>();
  private gen = 0;
  /** Rectangles given by layout groups this frame (child → rect in its parent's space). */
  private readonly laidOut = new Map<GameObject, Rect>();

  constructor(
    private readonly host: HTMLElement,
    private readonly opts: UIRendererOptions,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'rs-ui-root';
    Object.assign(this.root.style, { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', pointerEvents: 'none', overflow: 'hidden', fontFamily: "'Segoe UI', system-ui, sans-serif", userSelect: 'none' });
    host.appendChild(this.root);
    hitOwner = this;
    EventSystem._setUIHitTest((x, y) => this.hitTest(x, y));
    if (!document.getElementById(STYLE_ID)) {
      const st = document.createElement('style');
      st.id = STYLE_ID;
      st.textContent = STYLE;
      document.head.appendChild(st);
    }
  }

  sync(scene: Scene): void {
    const gen = ++this.gen;
    const H = UI.referenceHeight;
    const scale = (this.host.clientHeight || H) / H;
    const W = (this.host.clientWidth || H) / scale;
    this.root.style.width = `${W}px`;
    this.root.style.height = `${H}px`;
    this.root.style.transform = `scale(${scale})`;
    const interactive = this.opts.interactive();
    this.laidOut.clear();
    let order = 0;
    for (const go of scene.allGameObjects()) {
      const comps = go.components.filter((c): c is UIComponent => c instanceof UIComponent);
      if (!comps.length) continue;
      let e = this.entries.get(go);
      if (!e) e = this.create(go);
      e.gen = gen;
      const layout = comps[0];
      // parent element: nearest parent object with UI
      let parentEl: HTMLElement = this.root;
      let pw = W;
      let ph = H;
      for (let p = go.parent; p; p = p.parent) {
        const pe = this.entries.get(p);
        if (pe && firstUI(p)) {
          parentEl = pe.el;
          pw = parseFloat(pe.el.style.width) || firstUI(p)!.width;
          ph = parseFloat(pe.el.style.height) || firstUI(p)!.height;
          break;
        }
      }
      if (e.parent !== parentEl) {
        parentEl.appendChild(e.el);
        e.parent = parentEl;
      }
      e.el.style.zIndex = String(++order);
      // rectangle (reference pixels; y offset is upwards), or the one a parent layout group gave
      let r = this.laidOut.get(go);
      if (!r) {
        if (layout.anchor === 'Stretch') r = { left: layout.x, top: layout.y, w: Math.max(0, pw - 2 * layout.x), h: Math.max(0, ph - 2 * layout.y) };
        else {
          const [ax, ay] = anchorOf(layout.anchor);
          r = { left: ax * pw + layout.x - ax * layout.width, top: ay * ph - layout.y - ay * layout.height, w: layout.width, h: layout.height };
        }
      }
      const group = go.getComponent(UILayoutGroup);
      if (group?.enabled) r = this.layoutChildren(go, group, r);
      const s = e.el.style;
      s.left = `${r.left}px`;
      s.top = `${r.top}px`;
      s.width = `${r.w}px`;
      s.height = `${r.h}px`;
      const shown = go.visibleInHierarchy && comps.some((c) => c.enabled);
      s.display = shown ? 'flex' : 'none';
      s.opacity = String(layout.opacity);
      // looks
      const panel = go.getComponent(UIPanel);
      const image = go.getComponent(UIImage);
      const text = go.getComponent(UIText);
      const button = go.getComponent(UIButton);
      const scroll = go.getComponent(UIScrollView);
      let bg = 'transparent';
      let bgImage = 'none';
      let radius = 0;
      let border = 'none';
      if (panel?.enabled) {
        bg = css(panel.color, panel.backgroundOpacity);
        radius = panel.cornerRadius;
        border = panel.borderWidth > 0 ? `${panel.borderWidth}px solid ${css(panel.borderColor)}` : 'none';
      }
      if (scroll?.enabled) bg = css(scroll.color, scroll.backgroundOpacity);
      if (image?.enabled) {
        // runtime Texture2D: its PNG data URL (cached per version); render textures are not shown in the DOM UI
        const rt = image.image.startsWith('runtime:') ? Texture2D.fromRef(image.image)?.toDataURL() : null;
        if (rt) bgImage = `url("${rt}")`;
        else if (image.image && !image.image.startsWith('runtime:') && !image.image.endsWith('.rt.json')) bgImage = `url("${Assets.url(image.image)}")`;
        bg = css(image.color);
      }
      if (button?.enabled) {
        bg = css(button._hover && interactive && button.interactable ? button.hoverColor : button.color, button.interactable ? 1 : 0.5);
        radius = button.cornerRadius;
      }
      s.backgroundColor = bg;
      s.backgroundImage = bgImage;
      s.backgroundBlendMode = image?.image ? 'multiply' : 'normal';
      s.borderRadius = `${radius}px`;
      s.border = border;
      s.cursor = button?.enabled && interactive ? 'pointer' : 'default';
      const control = this.syncControl(go, e, interactive);
      s.pointerEvents = interactive ? (button?.enabled || control || scroll?.enabled ? 'auto' : 'none') : this.opts.onPick ? 'auto' : 'none';
      s.outline = this.opts.isSelected?.(go) ? '2px solid #3a9cff' : 'none';
      // scroll views clip and scroll their children
      if (scroll?.enabled) {
        e.el.classList.add('rs-ui-scroll');
        s.overflowY = scroll.vertical ? 'auto' : 'hidden';
        s.overflowX = scroll.horizontal ? 'auto' : 'hidden';
        s.alignItems = 'flex-start';
        if (scroll._scrollRequest) {
          e.el.scrollTop = scroll._scrollRequest.y * Math.max(0, e.el.scrollHeight - e.el.clientHeight);
          e.el.scrollLeft = scroll._scrollRequest.x * Math.max(0, e.el.scrollWidth - e.el.clientWidth);
          scroll._scrollRequest = null;
        }
        scroll._scroll.x = e.el.scrollLeft;
        scroll._scroll.y = e.el.scrollTop;
      } else if (e.el.classList.contains('rs-ui-scroll')) {
        e.el.classList.remove('rs-ui-scroll');
        s.overflow = 'visible';
      }
      // text
      const label = button?.enabled ? button.text : text?.enabled ? text.text : '';
      if (e.text.textContent !== label) e.text.textContent = label;
      e.text.style.display = label ? '' : 'none';
      const ts = e.text.style;
      if (button?.enabled) {
        ts.fontSize = `${button.fontSize}px`;
        ts.color = css(button.textColor);
        ts.fontWeight = '600';
        ts.textAlign = 'center';
        ts.textShadow = 'none';
        s.justifyContent = 'center';
      } else if (text?.enabled) {
        ts.fontSize = `${text.fontSize}px`;
        ts.color = css(text.color);
        ts.fontWeight = text.bold ? '700' : '400';
        ts.textAlign = text.align;
        ts.textShadow = text.shadow ? '0 1px 2px rgba(0,0,0,0.85), 0 0 1px rgba(0,0,0,0.9)' : 'none';
        s.justifyContent = text.align === 'left' ? 'flex-start' : text.align === 'right' ? 'flex-end' : 'center';
      }
    }
    for (const [go, e] of this.entries)
      if (e.gen !== gen) {
        e.el.remove();
        this.entries.delete(go);
      }
  }

  /** Rectangles of a layout group's visible UI children (stored for them); returns the group's own rect (fit to content). */
  private layoutChildren(go: GameObject, g: UILayoutGroup, r: Rect): Rect {
    const kids = go.children.map((c) => [c, firstUI(c)] as const).filter((x): x is readonly [GameObject, UIComponent] => !!x[1] && x[0].visibleInHierarchy && x[1].enabled);
    const p = g.padding;
    const align = (free: number) => (g.childAlignment === 'Center' ? free / 2 : g.childAlignment === 'End' ? free : 0);
    if (g.direction === 'Grid') {
      const cols = Math.max(1, Math.floor((r.w - 2 * p + g.spacing) / (g.cellWidth + g.spacing)));
      const usedW = cols * g.cellWidth + (cols - 1) * g.spacing;
      kids.forEach(([c], i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        this.laidOut.set(c, { left: p + align(r.w - 2 * p - usedW) + col * (g.cellWidth + g.spacing), top: p + row * (g.cellHeight + g.spacing), w: g.cellWidth, h: g.cellHeight });
      });
      const rows = Math.ceil(kids.length / cols);
      return g.fitContent ? { ...r, h: 2 * p + rows * g.cellHeight + Math.max(0, rows - 1) * g.spacing } : r;
    }
    const vertical = g.direction === 'Vertical';
    let at = p;
    for (const [c, ui] of kids) {
      const w = vertical ? (g.controlChildWidth ? r.w - 2 * p : ui.width) : ui.width;
      const h = vertical ? ui.height : g.controlChildHeight ? r.h - 2 * p : ui.height;
      this.laidOut.set(c, vertical ? { left: p + align(r.w - 2 * p - w), top: at, w, h } : { left: at, top: p + align(r.h - 2 * p - h), w, h });
      at += (vertical ? h : w) + g.spacing;
    }
    const content = at - (kids.length ? g.spacing : 0) + p;
    if (!g.fitContent) return r;
    return vertical ? { ...r, h: content } : { ...r, w: content };
  }

  /** The DOM control of a Slider / Toggle / InputField / Dropdown (created on first use, rebuilt when the kind changes). */
  private syncControl(go: GameObject, e: Entry, interactive: boolean): boolean {
    const slider = go.getComponent(UISlider);
    const toggle = go.getComponent(UIToggle);
    const input = go.getComponent(UIInputField);
    const drop = go.getComponent(UIDropdown);
    const kind = slider?.enabled ? 'slider' : toggle?.enabled ? 'toggle' : input?.enabled ? 'input' : drop?.enabled ? 'dropdown' : '';
    if (e.control && e.control.kind !== kind) {
      e.control.el.remove();
      e.control = null;
    }
    if (!kind) return false;
    if (!e.control) e.control = this.createControl(go, kind);
    const c = e.control;
    c.el.style.pointerEvents = interactive ? 'auto' : 'none';
    if (slider && kind === 'slider') {
      const el = c.el as HTMLInputElement;
      const lo = Math.min(slider.min, slider.max);
      const hi = Math.max(slider.min, slider.max);
      el.min = String(lo);
      el.max = String(hi);
      el.step = slider.wholeNumbers ? '1' : 'any';
      if (document.activeElement !== el || !interactive) el.value = String(slider.value);
      el.disabled = !slider.interactable;
      const h = parseFloat(e.el.style.height) || slider.height;
      el.style.setProperty('--p', `${(slider.normalizedValue * 100).toFixed(2)}%`);
      el.style.setProperty('--fill', css(slider.fillColor));
      el.style.setProperty('--track', css(slider.trackColor));
      el.style.setProperty('--handle', css(slider.handleColor));
      el.style.setProperty('--th', `${Math.min(28, Math.max(12, h * 0.7))}px`);
    } else if (toggle && kind === 'toggle') {
      const { box, check, label } = c.parts;
      const h = parseFloat(e.el.style.height) || toggle.height;
      const size = Math.min(h, 28);
      Object.assign(box.style, { width: `${size}px`, height: `${size}px`, background: css(toggle.boxColor) });
      check.style.background = css(toggle.checkColor);
      check.style.visibility = toggle.isOn ? 'visible' : 'hidden';
      if (label.textContent !== toggle.label) label.textContent = toggle.label;
      Object.assign(label.style, { fontSize: `${toggle.fontSize}px`, color: css(toggle.textColor) });
      c.el.style.opacity = toggle.interactable ? '1' : '0.5';
    } else if (input && kind === 'input') {
      const el = c.el as HTMLInputElement;
      el.type = input.password ? 'password' : 'text';
      el.placeholder = input.placeholder;
      if (document.activeElement !== el && el.value !== input.text) el.value = input.text;
      el.maxLength = input.maxLength > 0 ? input.maxLength : 524288;
      el.disabled = !input.interactable;
      Object.assign(el.style, { fontSize: `${input.fontSize}px`, color: css(input.textColor), background: css(input.color) });
    } else if (drop && kind === 'dropdown') {
      const el = c.el as HTMLSelectElement;
      const sig = drop.options.join('\u0001');
      if (el.dataset.sig !== sig) {
        el.replaceChildren(...drop.options.map((o, i) => Object.assign(document.createElement('option'), { value: String(i), textContent: o })));
        el.dataset.sig = sig;
      }
      if (el.value !== String(drop.value)) el.value = String(drop.value);
      el.disabled = !drop.interactable;
      Object.assign(el.style, { fontSize: `${drop.fontSize}px`, color: css(drop.textColor), background: css(drop.color) });
    }
    return true;
  }

  private createControl(go: GameObject, kind: string): NonNullable<Entry['control']> {
    const e = this.entries.get(go)!;
    const stop = (ev: Event) => ev.stopPropagation();
    let el: HTMLElement;
    const parts: Record<string, HTMLElement> = {};
    if (kind === 'slider') {
      const i = document.createElement('input');
      i.type = 'range';
      i.className = 'rs-ui-slider';
      i.addEventListener('input', () => go.getComponent(UISlider)?.setValue(Number(i.value)));
      el = i;
    } else if (kind === 'toggle') {
      el = document.createElement('div');
      el.className = 'rs-ui-toggle';
      parts.box = document.createElement('span');
      parts.box.className = 'rs-ui-box';
      parts.check = document.createElement('span');
      parts.check.className = 'rs-ui-check';
      parts.box.appendChild(parts.check);
      parts.label = document.createElement('span');
      el.append(parts.box, parts.label);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const t = go.getComponent(UIToggle);
        if (!t || !t.interactable || !this.opts.interactive()) return;
        // a radio button stays on when clicked again
        t.setOn(t.group ? true : !t.isOn);
      });
    } else if (kind === 'input') {
      const i = document.createElement('input');
      i.className = 'rs-ui-input';
      i.addEventListener('input', () => go.getComponent(UIInputField)?._typed(i.value));
      i.addEventListener('change', () => go.getComponent(UIInputField)?._ended());
      i.addEventListener('keydown', (ev) => {
        ev.stopPropagation(); // typing doesn't drive the game
        if (ev.key === 'Enter') i.blur();
      });
      i.addEventListener('keyup', stop);
      el = i;
    } else {
      const s = document.createElement('select');
      s.className = 'rs-ui-select';
      s.addEventListener('change', () => go.getComponent(UIDropdown)?.setValue(Number(s.value)));
      el = s;
    }
    el.addEventListener('pointerdown', stop);
    e.el.insertBefore(el, e.text);
    return { kind, el, parts };
  }

  private create(go: GameObject): Entry {
    const el = document.createElement('div');
    el.className = 'rs-ui-el';
    el.dataset.rsObject = String(go.id);
    Object.assign(el.style, { position: 'absolute', boxSizing: 'border-box', alignItems: 'center', backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat', transition: 'background-color 0.08s' });
    const text = document.createElement('span');
    Object.assign(text.style, { width: '100%', padding: '0 6px', whiteSpace: 'pre-wrap', lineHeight: '1.15', pointerEvents: 'none' });
    el.appendChild(text);
    el.addEventListener('pointerenter', () => {
      const b = go.getComponent(UIButton);
      if (b) b._hover = true;
    });
    el.addEventListener('pointerleave', () => {
      const b = go.getComponent(UIButton);
      if (b) b._hover = false;
    });
    el.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      if (this.opts.interactive()) return;
      ev.preventDefault();
      this.opts.onPick?.(go, ev.ctrlKey || ev.shiftKey);
    });
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.opts.interactive()) go.getComponent(UIButton)?.click();
    });
    el.addEventListener('wheel', (ev) => {
      if (go.getComponent(UIScrollView)?.enabled) ev.stopPropagation(); // the scroll view scrolls, the game doesn't zoom
    });
    const e: Entry = { el, text, gen: 0, parent: null, control: null };
    this.entries.set(go, e);
    return e;
  }

  /** Topmost shown UI object under a game-view point (Input coordinates), for EventSystem pointer handlers. */
  hitTest(x: number, y: number): GameObject | null {
    const ref = Input._element()?.getBoundingClientRect();
    if (!ref) return null;
    const cx = ref.left + x;
    const cy = ref.top + y;
    let best: { go: GameObject; el: HTMLElement } | null = null;
    for (const [go, e] of this.entries) {
      if (e.el.style.display === 'none' || !e.el.isConnected) continue;
      const r = e.el.getBoundingClientRect();
      if (cx < r.left || cy < r.top || cx >= r.right || cy >= r.bottom) continue;
      // hidden ancestors hide the element too
      let shown = true;
      for (let p = e.el.parentElement; p && p !== this.root; p = p.parentElement) if (p.style.display === 'none') shown = false;
      if (!shown) continue;
      // later in document order = drawn on top (children follow their parent)
      if (!best || best.el.compareDocumentPosition(e.el) & Node.DOCUMENT_POSITION_FOLLOWING) best = { go, el: e.el };
    }
    return best?.go ?? null;
  }

  dispose(): void {
    if (hitOwner === this) (EventSystem._setUIHitTest(null), (hitOwner = null));
    this.root.remove();
    this.entries.clear();
  }
}

export { Types };
