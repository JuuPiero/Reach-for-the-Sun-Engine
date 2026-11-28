import { Debug } from '../Debug';
import { Component } from '../GameObject';
import { Input } from '../Input';
import { field, Types } from '../reflection';

/**
 * Sends the input actions (Project Settings ▸ Input) to the components of its object as messages, like Unity's PlayerInput with
 * Send Messages: buttons call `on<Action>()` when pressed and `on<Action>Released()` when released; axis actions call
 * `on<Action>(value)` whenever the value changes. `actions` limits the list (empty = every action), `pad` picks the gamepad
 * (local multiplayer: one PlayerInput per player).
 */
export class PlayerInput extends Component {
  @field({ type: 'int', min: 0, max: 3 }) pad = 0;
  @field({ type: 'string', array: true }) actions: string[] = [];
  private _values = new Map<string, number>();

  update(): void {
    const list = this.actions.length ? Input.actions.filter((a) => this.actions.includes(a.name)) : Input.actions;
    for (const a of list) {
      const name = a.name.replace(/[^\w]/g, '');
      if (a.negative || a.positive || a.gamepadAxis) {
        const v = Input.getActionValue(a.name, this.pad);
        if (v !== (this._values.get(a.name) ?? 0)) {
          this._values.set(a.name, v);
          this.send(`on${name}`, v);
        }
      } else {
        if (Input.getActionDown(a.name, this.pad)) this.send(`on${name}`);
        if (Input.getActionUp(a.name, this.pad)) this.send(`on${name}Released`);
      }
    }
  }

  private send(method: string, arg?: number): void {
    for (const c of this.gameObject.components) {
      if (c === this || !c.enabled) continue;
      const f = (c as unknown as Record<string, ((v?: number) => void) | undefined>)[method];
      if (typeof f !== 'function') continue;
      try {
        f.call(c, arg);
      } catch (e) {
        Debug.exception(e, c);
      }
    }
  }
}

Types.register(PlayerInput, 'PlayerInput', 'component', { menu: 'Input/Player Input', single: true });
