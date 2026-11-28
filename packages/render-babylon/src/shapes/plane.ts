import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { RenderModules } from '../modules';

RenderModules.shapes.Plane = (name, scene) => CreatePlane(name, { size: 1, sideOrientation: 2 /* DOUBLESIDE */ }, scene);
