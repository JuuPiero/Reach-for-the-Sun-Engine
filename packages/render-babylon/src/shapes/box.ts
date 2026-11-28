import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { RenderModules } from '../modules';

RenderModules.shapes.Box = (name, scene) => CreateBox(name, { size: 1 }, scene);
