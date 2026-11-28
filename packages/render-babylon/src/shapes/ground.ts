import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { RenderModules } from '../modules';

RenderModules.shapes.Ground = (name, scene) => CreateGround(name, { width: 1, height: 1 }, scene);
