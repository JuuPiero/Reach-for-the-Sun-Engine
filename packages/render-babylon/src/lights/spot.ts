import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { RenderModules } from '../modules';

RenderModules.lights.Spot = (name, scene) => {
  return new SpotLight(name, Vector3.Zero(), Vector3.Forward(), Math.PI / 4, 2, scene);
};
