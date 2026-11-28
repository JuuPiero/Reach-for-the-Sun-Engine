import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { RenderModules } from '../modules';

RenderModules.shapes.Capsule = (name, scene) => CreateCapsule(name, { height: 2, radius: 0.5, tessellation: 24 }, scene);
