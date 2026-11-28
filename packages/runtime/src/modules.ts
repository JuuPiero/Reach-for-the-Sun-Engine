import type { Scene } from '@rs/core';

/**
 * Optional parts of the game player, installed by importing their module (game builds import only what the build plan
 * needs through `virtual:rs/modules`): `ui.ts` = the DOM UI overlay (UIText / UIImage / UIPanel / UIButton).
 */
export interface UIOverlayLike {
  root: HTMLElement;
  sync(scene: Scene): void;
  dispose(): void;
}

export const RuntimeModules: {
  ui?: new (host: HTMLElement, opts: { interactive: () => boolean }) => UIOverlayLike;
} = {};
