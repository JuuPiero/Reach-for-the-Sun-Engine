import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { RenderModules } from '../modules';

RenderModules.lights.Directional = (name, scene) => {
  const l = new DirectionalLight(name, new Vector3(0, -1, 0), scene);
  l.position = new Vector3(0, 30, 0);
  return l;
};
