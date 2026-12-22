import test from 'node:test';
import assert from 'node:assert/strict';
import { Assets, Color3, completeShaderStage, DEFAULT_VERTEX, Material, parseShader, Shader, Vector3, getFields } from '@rs/core';

const SRC = `// test
@properties
color _Tint = 0.2, 0.4, 1   // the tint
float _Speed = 2            // range 0 10
vector _Offset = 1, 2
texture _MainTex
bogus line
@fragment
varying vec2 vUV;
uniform float _Wind;
uniform sampler2D _Noise;
void main() { gl_FragColor = vec4(_Tint * texture2D(_MainTex, vUV).rgb * rs_LightColor + _Wind, 1.0); }
`;

test('parseShader: properties (defaults, ranges), default vertex, globals, built-ins, errors', () => {
  const d = parseShader(SRC);
  assert.deepEqual(
    d.properties.map((p) => [p.name, p.kind, p.default]),
    [
      ['_Tint', 'color', [0.2, 0.4, 1]],
      ['_Speed', 'float', 2],
      ['_Offset', 'vector', [1, 2, 0, 0]],
      ['_MainTex', 'texture', ''],
    ],
  );
  assert.deepEqual(d.properties[1].range, [0, 10]);
  assert.equal(d.vertex, DEFAULT_VERTEX);
  assert.deepEqual(d.globals, [
    { name: '_Wind', type: 'float' },
    { name: '_Noise', type: 'sampler2D' },
  ]);
  assert.ok(d.builtins.includes('rs_LightColor') && d.builtins.includes('world') && d.builtins.includes('viewProjection'));
  assert.deepEqual(d.errors, ["property line not understood: 'bogus line'"]);
  assert.match(parseShader('@properties\nfloat _A = 1').errors[0], /no @fragment/);
  // missing uniform declarations are added after the precision line
  const f = completeShaderStage(d.fragment, d);
  assert.match(f, /^precision highp float;\nuniform vec3 _Tint;\nuniform sampler2D _MainTex;\nuniform vec3 rs_LightColor;\n/);
  assert.ok(!/uniform float _Speed/.test(f), 'unused properties are not declared');
  const twice = completeShaderStage('precision mediump float;\nuniform vec3 _Tint;\nvoid main(){ gl_FragColor = vec4(_Tint, 1.0); }', d);
  assert.equal(twice.match(/uniform vec3 _Tint/g)!.length, 1);
});

test('Material shader values: by name in a hidden JSON field, defaults when unset; Shader globals', async () => {
  const m = new Material();
  assert.ok(getFields(Material).some((f) => f.name === 'shader' && f.type === 'asset'));
  assert.ok(getFields(Material).find((f) => f.name === 'shaderValues')!.hidden);
  m.setFloat('_Speed', 4);
  m.setColor('_Tint', new Color3(1, 0, 0));
  m.setVector('_Offset', new Vector3(1, 2, 3));
  m.setTexture('_MainTex', 'Assets/T.png');
  assert.deepEqual(JSON.parse(m.shaderValues), { _Speed: 4, _Tint: [1, 0, 0], _Offset: [1, 2, 3, 0], _MainTex: 'Assets/T.png' });
  assert.equal(m.getValue('_Speed'), 4);
  m.clearValue('_Speed');
  assert.equal(m.getValue('_Speed'), undefined);
  m.shaderValues = 'not json';
  assert.deepEqual(m.ShaderValues, {});
  const v0 = Shader.GlobalsVersion;
  Shader.setGlobalFloat('_Wind', 0.5);
  Shader.setGlobalColor('_Fog', new Color3(0.1, 0.2, 0.3));
  assert.equal(Shader.getGlobal('_Wind'), 0.5);
  assert.ok(Shader.GlobalsVersion > v0);
  Shader._clearGlobals();
  assert.equal(Shader.getGlobal('_Wind'), undefined);
  // loading through Assets (shared definition, Assets.load by kind)
  (globalThis as { fetch: unknown }).fetch = async (url: string) => ({ ok: true, status: 200, text: async () => (url.endsWith('W.shader') ? SRC : '') });
  Assets.baseUrl = '/s/';
  const a = await Assets.loadShader('Assets/W.shader');
  assert.equal(a, Assets.getShader('Assets/W.shader'));
  assert.equal(await Assets.load('Assets/W.shader'), a);
  Assets.invalidate('Assets/W.shader');
  assert.equal(Assets.getShader('Assets/W.shader'), null);
});
