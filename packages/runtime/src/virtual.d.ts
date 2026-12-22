declare module 'virtual:rs/scripts' {
  export const scripts: string[];
}
declare module 'virtual:rs/project' {
  export const project: import('@rs/core').ProjectSettingsJson & { name: string; startScene: string };
  /** Absolute project folder (editor only, '' in games). */
  export const projectRoot: string;
  /** Files under Assets/Resources (Resources.load). */
  export const resources: string[];
}
declare module 'virtual:rs/physics' {
  /** Loads the physics provider (no-op in games that don't use physics). */
  export function initPhysics(): Promise<void>;
}
declare module 'virtual:rs/modules' {
  /** Optional engine modules of this build (render modules, UI overlay), from the build plan. */
  export const modules: string[];
}
