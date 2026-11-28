import { RuntimeModules } from './modules';
import { UIRenderer } from './UIRenderer';

/** Game builds with UI components: the DOM overlay drawing them. */
RuntimeModules.ui = UIRenderer;
