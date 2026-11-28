import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { RenderModules } from './modules';

/** Environment bloom / FXAA: Babylon's DefaultRenderingPipeline on the camera being drawn. */
RenderModules.post = { create: (scene, camera) => new DefaultRenderingPipeline('__rsPipeline', false, scene, [camera]) };
