import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { RenderModules } from '../modules';

RenderModules.lights.Ambient = (name, scene) => {
  return new HemisphericLight(name, Vector3.Up(), scene);
};
