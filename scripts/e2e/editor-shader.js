// Custom shaders (milestone 24, scratch copy of examples/Demo — writes files): Create ▸ Shader, a Material using it on Crate_00,
// ShaderMaterial compiled in the view, property edit + global, uniform values follow (the screenshot shows the crate green at half brightness; the global stays set), scene saved for a build.
(async () => {
  const E = window.__rsEditor;
  const core = window.__rsCore ?? (await import('/@id/@rs/core'));
  const out = [];
  const check = (name, ok, extra) => out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 10000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try {
        if (await f()) return true;
      } catch {}
      await wait(100);
    }
    return false;
  };
  const errors = [];
  const oe = console.error;
  console.error = (...a) => (errors.push(a.join(' ')), oe(...a));
  // flat unlit shader: tint × global brightness (easy to read back)
  const shaderPath = await E.createShader('Assets/Materials', 'Flat');
  check('Create ▸ Shader writes a .shader file', shaderPath.endsWith('.shader') && (await fetch('/project/' + shaderPath)).ok, shaderPath);
  const flat = `@properties\ncolor _Tint = 1, 0, 0\n@fragment\nuniform float _Bright;\nvoid main() { gl_FragColor = vec4(_Tint * (_Bright > 0.0 ? _Bright : 1.0), 1.0); }\n`;
  await fetch('/__rs/api/file?path=' + encodeURIComponent(shaderPath), { method: 'PUT', body: flat });
  core.Assets.invalidate(shaderPath);
  const matPath = await E.createUserData('Material', 'Assets/Materials');
  const mat = await core.Assets.loadUserData(matPath);
  E.setField(mat, 'shader', shaderPath, false);
  const crate = E.scene.find('Crate_00');
  const mesh = crate.getComponent(core.Mesh);
  E.select([crate.id]);
  E.setField(mesh, 'material', mat, false);
  const V = window.__rsView;
  const bmat = () => V.backend.meshesOf(crate)[0]?.material;
  check('mesh draws a ShaderMaterial', await until(() => bmat()?.getClassName() === 'ShaderMaterial'), bmat()?.getClassName());
  check('shader compiled', await until(() => bmat().isReady(V.backend.meshesOf(crate)[0])));
  // uniform values the ShaderMaterial holds (the screenshot after this script shows the crate green and darker)
  const u = () => ({ tint: bmat()._colors3?._Tint?.asArray?.(), bright: bmat()._floats?._Bright });
  check('tint property applied (red default)', await until(() => u().tint?.join() === '1,0,0'), u());
  E.setField(mat, 'shaderValues', JSON.stringify({ _Tint: [0, 1, 0] }), false);
  core.Shader.setGlobalFloat('_Bright', 0.5);
  check('property edit + global follow', await until(() => u().tint?.join() === '0,1,0' && u().bright === 0.5), u());
  // Inspector section of the material asset
  await E.selectAsset(matPath);
  check('Inspector shows the shader property', await until(() => document.querySelector('[data-shader-prop="_Tint"]')));
  await E.saveScene();
  E.select([crate.id]);
  check('no console errors', !errors.length, errors.slice(0, 3));
  console.error = oe;
  return out;
})();
