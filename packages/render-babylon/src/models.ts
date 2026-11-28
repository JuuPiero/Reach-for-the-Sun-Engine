import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/loaders/glTF';
import '@babylonjs/core/Animations/animatable';
import { RenderModules } from './modules';

/** glTF / GLB models (Mesh shape 'Model'): asset containers instantiated per object, clips driven by Motion. */
RenderModules.models = { load: (url, scene) => LoadAssetContainerAsync(url, scene) };
