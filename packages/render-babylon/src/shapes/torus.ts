import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { RenderModules } from '../modules';

RenderModules.shapes.Torus = (name, scene) => CreateTorus(name, { diameter: 1, thickness: 0.3, tessellation: 32 }, scene);
