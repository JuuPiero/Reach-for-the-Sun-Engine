import { Debug } from '../Debug';
import { Component, type GameObject } from '../GameObject';
import { Color3 } from '../math';
import { field, Types } from '../reflection';

/**
 * In-game UI (HUD, menus) drawn over the game view by the UI renderer (runtime/src/UIRenderer.ts, DOM). Every UI component
 * places its GameObject in a rectangle: `anchor` (a corner / edge / centre of the parent rectangle, or Stretch), `x` / `y`
 * offset and `width` / `height`, in reference pixels (`UI.referenceHeight` tall screen; the UI scales with the window). The parent
 * rectangle is the nearest parent GameObject with a UI component, else the screen. Later objects draw on top.
 */
export const UI_ANCHORS = ['TopLeft', 'Top', 'TopRight', 'Left', 'Center', 'Right', 'BottomLeft', 'Bottom', 'BottomRight', 'Stretch'] as const;
export type UIAnchor = (typeof UI_ANCHORS)[number];

export const UI = {
  /** The UI is laid out for a screen this many pixels tall, then scaled. */
  referenceHeight: 720,
};

export abstract class UIComponent extends Component {
  @field({ type: 'enum', options: UI_ANCHORS, header: 'Layout' }) anchor: UIAnchor = 'Center';
  x = 0;
  y = 0;
  @field({ min: 0 }) width = 200;
  @field({ min: 0 }) height = 50;
  /** 0..1 */
  @field({ min: 0, max: 1, step: 0.01 }) opacity = 1;
}

export const TEXT_ALIGN = ['left', 'center', 'right'] as const;

export class UIText extends UIComponent {
  @field({ header: 'Text' }) text = 'Text';
  @field({ min: 1 }) fontSize = 24;
  color = new Color3(1, 1, 1);
  bold = false;
  @field({ type: 'enum', options: TEXT_ALIGN }) align: (typeof TEXT_ALIGN)[number] = 'center';
  /** Outline / shadow for readability over the game. */
  shadow = true;
}

export class UIImage extends UIComponent {
  @field({ type: 'asset', assetKind: ['png', 'jpg', 'jpeg', 'webp'], header: 'Image' }) image = '';
  /** Tint (multiplies the image; the fill colour without an image). */
  color = new Color3(1, 1, 1);
}

export class UIPanel extends UIComponent {
  @field({ header: 'Panel' }) color = new Color3(0.08, 0.08, 0.09);
  @field({ min: 0, max: 1, step: 0.01 }) backgroundOpacity = 0.8;
  @field({ min: 0 }) cornerRadius = 6;
  borderColor = new Color3(1, 0.54, 0.12);
  @field({ min: 0 }) borderWidth = 0;
}

export class UIButton extends UIComponent {
  @field({ header: 'Button' }) text = 'Button';
  @field({ min: 1 }) fontSize = 22;
  textColor = new Color3(0.07, 0.04, 0.01);
  color = new Color3(1, 0.54, 0.12);
  hoverColor = new Color3(1, 0.68, 0.36);
  @field({ min: 0 }) cornerRadius = 6;
  interactable = true;
  /** On click: call `method` on the components of `target` (RE / Unity-style persistent event). */
  @field({ type: 'gameobject', header: 'On Click' }) target: GameObject | null = null;
  method = '';
  private _handlers: (() => void)[] = [];
  /** @internal hovered / pressed state (renderer). */
  _hover = false;

  /** Adds a click handler from a script. */
  onClick(handler: () => void): () => void {
    this._handlers.push(handler);
    return () => (this._handlers = this._handlers.filter((h) => h !== handler));
  }

  /** Clicks the button (the renderer calls it; scripts can too). */
  click(): void {
    if (!this.interactable) return;
    for (const h of [...this._handlers]) {
      try {
        h();
      } catch (e) {
        Debug.exception(e, this);
      }
    }
    if (this.target && this.method) {
      let called = false;
      for (const c of this.target.components) {
        const f = (c as unknown as Record<string, unknown>)[this.method];
        if (typeof f === 'function') {
          called = true;
          try {
            (f as () => void).call(c);
          } catch (e) {
            Debug.exception(e, c);
          }
        }
      }
      if (!called) Debug.warn(`${this.gameObject.name}: no method '${this.method}' on ${this.target.name}`);
    }
  }
}

/** Calls `method(arg)` on the components of `target` (persistent UI events); warns when nothing has it. */
export function invokePersistent(owner: Component, target: GameObject | null, method: string, arg?: unknown): void {
  if (!target || !method) return;
  let called = false;
  for (const c of target.components) {
    const f = (c as unknown as Record<string, unknown>)[method];
    if (typeof f !== 'function') continue;
    called = true;
    try {
      (f as (a?: unknown) => void).call(c, arg);
    } catch (e) {
      Debug.exception(e, c);
    }
  }
  if (!called) Debug.warn(`${owner.gameObject.name}: no method '${method}' on ${target.name}`);
}

/** Value handlers of a control (scripts) + the persistent target / method. */
abstract class UIValueControl<T> extends UIComponent {
  private _valueHandlers: ((v: T) => void)[] = [];
  /** Called with the new value when the player changes it (or a script through `setValue`). */
  onValueChanged(handler: (v: T) => void): () => void {
    this._valueHandlers.push(handler);
    return () => (this._valueHandlers = this._valueHandlers.filter((h) => h !== handler));
  }
  /** @internal */
  _emit(v: T, target: GameObject | null, method: string): void {
    for (const h of [...this._valueHandlers]) {
      try {
        h(v);
      } catch (e) {
        Debug.exception(e, this);
      }
    }
    invokePersistent(this, target, method, v);
  }
}

export class UISlider extends UIValueControl<number> {
  @field({ header: 'Slider' }) value = 0.5;
  min = 0;
  max = 1;
  wholeNumbers = false;
  vertical = false;
  trackColor = new Color3(0.16, 0.16, 0.18);
  fillColor = new Color3(0.23, 0.61, 1);
  handleColor = new Color3(0.92, 0.92, 0.94);
  interactable = true;
  @field({ type: 'gameobject', header: 'On Value Changed' }) target: GameObject | null = null;
  method = '';

  /** Sets the value (clamped / rounded) and notifies like a player change. */
  setValue(v: number, notify = true): void {
    let n = Math.min(Math.max(v, Math.min(this.min, this.max)), Math.max(this.min, this.max));
    if (this.wholeNumbers) n = Math.round(n);
    if (n === this.value) return;
    this.value = n;
    if (notify) this._emit(n, this.target, this.method);
  }
  /** 0..1 position of the value. */
  get normalizedValue(): number {
    return this.max === this.min ? 0 : (this.value - this.min) / (this.max - this.min);
  }
}

export class UIToggle extends UIValueControl<boolean> {
  @field({ header: 'Toggle' }) isOn = false;
  label = 'Toggle';
  @field({ min: 1 }) fontSize = 20;
  textColor = new Color3(1, 1, 1);
  boxColor = new Color3(0.16, 0.16, 0.18);
  checkColor = new Color3(0.23, 0.61, 1);
  /** Toggles sharing a group name under the same parent act as radio buttons (one on). */
  group = '';
  interactable = true;
  @field({ type: 'gameobject', header: 'On Value Changed' }) target: GameObject | null = null;
  method = '';

  setOn(on: boolean, notify = true): void {
    if (on === this.isOn) return;
    this.isOn = on;
    // radio group: switch the others off
    if (on && this.group) {
      const siblings = this.gameObject.parent ? this.gameObject.parent.children : (this.gameObject.folder?.gameObjects ?? []);
      for (const g of siblings) {
        const t = g.getComponent(UIToggle);
        if (t && t !== this && t.group === this.group && t.isOn) t.setOn(false, notify);
      }
    }
    if (notify) this._emit(on, this.target, this.method);
  }
}

export class UIInputField extends UIValueControl<string> {
  @field({ header: 'Input Field' }) text = '';
  placeholder = 'Enter text…';
  @field({ min: 1 }) fontSize = 20;
  textColor = new Color3(0.08, 0.08, 0.1);
  color = new Color3(0.95, 0.95, 0.96);
  @field({ type: 'int', min: 0 }) maxLength = 0;
  password = false;
  interactable = true;
  @field({ type: 'gameobject', header: 'On End Edit' }) target: GameObject | null = null;
  method = '';
  private _endHandlers: ((v: string) => void)[] = [];
  /** Called when the player presses Enter or leaves the field. */
  onEndEdit(handler: (v: string) => void): () => void {
    this._endHandlers.push(handler);
    return () => (this._endHandlers = this._endHandlers.filter((h) => h !== handler));
  }
  /** @internal renderer: text typed. */
  _typed(v: string): void {
    const s = this.maxLength > 0 ? v.slice(0, this.maxLength) : v;
    if (s === this.text) return;
    this.text = s;
    this._emit(s, null, '');
  }
  /** @internal renderer: editing ended. */
  _ended(): void {
    for (const h of [...this._endHandlers]) {
      try {
        h(this.text);
      } catch (e) {
        Debug.exception(e, this);
      }
    }
    invokePersistent(this, this.target, this.method, this.text);
  }
}

export class UIDropdown extends UIValueControl<number> {
  @field({ type: 'string', array: true, header: 'Dropdown' }) options: string[] = ['Option A', 'Option B', 'Option C'];
  /** Index of the selected option. */
  @field({ type: 'int', min: 0 }) value = 0;
  @field({ min: 1 }) fontSize = 20;
  textColor = new Color3(0.08, 0.08, 0.1);
  color = new Color3(0.95, 0.95, 0.96);
  interactable = true;
  @field({ type: 'gameobject', header: 'On Value Changed' }) target: GameObject | null = null;
  method = '';

  get selectedText(): string {
    return this.options[this.value] ?? '';
  }
  setValue(i: number, notify = true): void {
    const n = Math.max(0, Math.min(this.options.length - 1, Math.round(i)));
    if (n === this.value) return;
    this.value = n;
    if (notify) this._emit(n, this.target, this.method);
  }
}

/** A clipped rectangle whose UI children scroll (mouse wheel / drag / scrollbar) when they extend past it. */
export class UIScrollView extends UIComponent {
  @field({ header: 'Scroll View' }) color = new Color3(0.08, 0.08, 0.09);
  @field({ min: 0, max: 1, step: 0.01 }) backgroundOpacity = 0.6;
  vertical = true;
  horizontal = false;
  /** @internal scroll offset in reference pixels (renderer). */
  _scroll = { x: 0, y: 0 };
  /** Scrolls to a 0..1 position (0 = top / left). */
  scrollTo(normalizedY: number, normalizedX = 0): void {
    this._scrollRequest = { x: normalizedX, y: normalizedY };
  }
  /** @internal */ _scrollRequest: { x: number; y: number } | null = null;
}

export const LAYOUT_DIRECTIONS = ['Vertical', 'Horizontal', 'Grid'] as const;
export const LAYOUT_ALIGN = ['Start', 'Center', 'End'] as const;

/**
 * Places the UI children of its object one after another (Vertical / Horizontal) or in a grid, ignoring their own anchors
 * (Unity's layout groups). Children keep their width / height unless Control Child Width / Height stretches them across.
 * `fitContent` resizes this object to its content along the layout direction (content size fitter, scroll view contents).
 */
export class UILayoutGroup extends Component {
  @field({ type: 'enum', options: LAYOUT_DIRECTIONS }) direction: (typeof LAYOUT_DIRECTIONS)[number] = 'Vertical';
  @field({ min: 0 }) spacing = 8;
  @field({ min: 0 }) padding = 8;
  @field({ type: 'enum', options: LAYOUT_ALIGN }) childAlignment: (typeof LAYOUT_ALIGN)[number] = 'Start';
  controlChildWidth = false;
  controlChildHeight = false;
  @field({ min: 1, visibleIf: (g: UILayoutGroup) => g.direction === 'Grid' }) cellWidth = 100;
  @field({ min: 1, visibleIf: (g: UILayoutGroup) => g.direction === 'Grid' }) cellHeight = 100;
  fitContent = false;
}

Types.register(UIText, 'UIText', 'component', { menu: 'UI/Text', single: true });
Types.register(UIImage, 'UIImage', 'component', { menu: 'UI/Image', single: true });
Types.register(UIPanel, 'UIPanel', 'component', { menu: 'UI/Panel', single: true });
Types.register(UIButton, 'UIButton', 'component', { menu: 'UI/Button', single: true });
Types.register(UISlider, 'UISlider', 'component', { menu: 'UI/Slider', single: true });
Types.register(UIToggle, 'UIToggle', 'component', { menu: 'UI/Toggle', single: true });
Types.register(UIInputField, 'UIInputField', 'component', { menu: 'UI/Input Field', single: true });
Types.register(UIDropdown, 'UIDropdown', 'component', { menu: 'UI/Dropdown', single: true });
Types.register(UIScrollView, 'UIScrollView', 'component', { menu: 'UI/Scroll View', single: true });
Types.register(UILayoutGroup, 'UILayoutGroup', 'component', { menu: 'UI/Layout Group', single: true });
