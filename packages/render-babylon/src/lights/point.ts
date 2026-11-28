import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { RenderModules } from '../modules';

RenderModules.lights.Point = (name, scene) => {
  return new PointLight(name, Vector3.Zero(), scene);
};
