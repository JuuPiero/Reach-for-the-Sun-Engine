import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { RenderModules } from '../modules';

RenderModules.shapes.Sphere = (name, scene) => CreateSphere(name, { diameter: 1, segments: 24 }, scene);
