import test from 'node:test';
import assert from 'node:assert/strict';
import { Behavior, GameObject, Scene, UIDropdown, UIInputField, UISlider, UIToggle } from '@rs/core';

test('UI controls: slider clamp / whole numbers / persistent call, toggle radio group, dropdown, input field max length + end edit', () => {
  const scene = new Scene('ui');
  const calls: unknown[] = [];
  class Receiver extends Behavior {
    onVolume(v: number) {
      calls.push(['volume', v]);
    }
    onName(v: string) {
      calls.push(['name', v]);
    }
  }
  const recv = new GameObject('Receiver');
  recv.addComponent(Receiver);
  scene.add(recv);

  const sg = new GameObject('Slider');
  const s = sg.addComponent(UISlider);
  s.min = 0;
  s.max = 10;
  s.wholeNumbers = true;
  s.target = recv;
  s.method = 'onVolume';
  const seen: number[] = [];
  s.onValueChanged((v) => seen.push(v));
  s.setValue(3.6);
  s.setValue(42);
  s.setValue(10); // unchanged: no event
  assert.equal(s.value, 10);
  assert.deepEqual(seen, [4, 10]);
  assert.deepEqual(calls, [['volume', 4], ['volume', 10]]);
  assert.equal(s.normalizedValue, 1);

  const parent = new GameObject('Group');
  scene.add(parent);
  const toggles = ['A', 'B', 'C'].map((n) => {
    const g = new GameObject(n);
    g.transform.setParent(parent.transform);
    const t = g.addComponent(UIToggle);
    t.group = 'mode';
    return t;
  });
  toggles[0].setOn(true);
  toggles[2].setOn(true);
  assert.deepEqual(toggles.map((t) => t.isOn), [false, false, true], 'radio group keeps one on');
  const lone = new GameObject('Lone').addComponent(UIToggle);
  const flips: boolean[] = [];
  lone.onValueChanged((v) => flips.push(v));
  lone.setOn(true);
  lone.setOn(false);
  assert.deepEqual(flips, [true, false]);

  const d = new GameObject('Drop').addComponent(UIDropdown);
  d.options = ['Low', 'Mid', 'High'];
  d.setValue(5);
  assert.equal(d.value, 2);
  assert.equal(d.selectedText, 'High');

  const fg = new GameObject('Field');
  const f = fg.addComponent(UIInputField);
  f.maxLength = 4;
  f.target = recv;
  f.method = 'onName';
  const typed: string[] = [];
  f.onValueChanged((v) => typed.push(v));
  f._typed('Hello');
  f._ended();
  assert.equal(f.text, 'Hell');
  assert.deepEqual(typed, ['Hell']);
  assert.deepEqual(calls.at(-1), ['name', 'Hell']);
});
