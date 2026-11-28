import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { RenderModules } from './modules';

/** Shadow maps of directional / spot lights with Shadows on (PCF). */
RenderModules.shadows = {
  create(light) {
    const g = new ShadowGenerator(2048, light);
    g.usePercentageCloserFiltering = true;
    g.bias = 0.0005;
    g.normalBias = 0.01;
    return g;
  },
};
