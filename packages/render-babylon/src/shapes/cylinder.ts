import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { RenderModules } from '../modules';

RenderModules.shapes.Cylinder = (name, scene) => CreateCylinder(name, { height: 1, diameter: 1, tessellation: 32 }, scene);
