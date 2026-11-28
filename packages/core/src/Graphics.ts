import { Color3 } from './math';
import { field, Types } from './reflection';
import { UserData } from './UserData';

/**
 * Low-level graphics data (drawn by the render module `graphics`):
 * - RenderTexture (`.rt.json`, a built-in UserData type): a texture a Camera renders into (`Camera.targetTexture`); use it as a
 *   material texture (Material.texture / emissiveMap can name the `.rt.json`) for screens, mirrors, minimaps.
 * - Texture2D: a texture made / edited by scripts (`setPixel`, `fill`, `apply()`), referenced by its `ref` string wherever an
 *   image path goes (Material.texture, SpriteRenderer.sprite, UIImage.image).
 */
export class RenderTexture extends UserData {
  @field({ type: 'int', min: 16, max: 4096 }) width = 512;
  @field({ type: 'int', min: 16, max: 4096 }) height = 512;
  /** Background of the camera rendering into it. */
  clearColor = new Color3(0.1, 0.1, 0.12);
}

const runtime = new Map<string, Texture2D>();
let nextId = 1;

export class Texture2D {
  readonly width: number;
  readonly height: number;
  /** RGBA bytes, rows top → bottom. */
  readonly pixels: Uint8ClampedArray;
  /** Reference string usable as an image path (`runtime:tex:<n>`). */
  readonly ref: string;
  /** Bumped by `apply()` (renderers re-upload). */
  version = 0;
  /** Nearest-neighbour sampling (pixel art) instead of bilinear. */
  pointFilter = true;
  private _url: { v: number; url: string } | null = null;

  constructor(width: number, height: number) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
    this.ref = `runtime:tex:${nextId++}`;
    runtime.set(this.ref, this);
  }
  /** The runtime texture of a `ref` string (null if it isn't one / was destroyed). */
  static fromRef(ref: string): Texture2D | null {
    return runtime.get(ref) ?? null;
  }
  setPixel(x: number, y: number, c: Color3, alpha = 1): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (Math.floor(y) * this.width + Math.floor(x)) * 4;
    this.pixels[i] = c.r * 255;
    this.pixels[i + 1] = c.g * 255;
    this.pixels[i + 2] = c.b * 255;
    this.pixels[i + 3] = alpha * 255;
  }
  getPixel(x: number, y: number): { color: Color3; alpha: number } {
    const i = (Math.min(this.height - 1, Math.max(0, Math.floor(y))) * this.width + Math.min(this.width - 1, Math.max(0, Math.floor(x)))) * 4;
    return { color: new Color3(this.pixels[i] / 255, this.pixels[i + 1] / 255, this.pixels[i + 2] / 255), alpha: this.pixels[i + 3] / 255 };
  }
  fill(c: Color3, alpha = 1): void {
    for (let i = 0; i < this.pixels.length; i += 4) {
      this.pixels[i] = c.r * 255;
      this.pixels[i + 1] = c.g * 255;
      this.pixels[i + 2] = c.b * 255;
      this.pixels[i + 3] = alpha * 255;
    }
  }
  /** Uploads the pixel changes (renderers pick them up next frame). */
  apply(): void {
    this.version++;
  }
  /** PNG data URL of the current pixels (DOM UI; cached per version). Null outside the browser. */
  toDataURL(): string | null {
    if (this._url?.v === this.version) return this._url.url;
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = this.width;
    c.height = this.height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(this.pixels), this.width, this.height), 0, 0);
    this._url = { v: this.version, url: c.toDataURL() };
    return this._url.url;
  }
  /** Releases the reference (renderers drop their copy). */
  destroy(): void {
    runtime.delete(this.ref);
  }
}

/** Whether an image reference is drawn by the graphics module (render texture asset or runtime texture). */
export function isGraphicsTextureRef(path: string): boolean {
  return path.startsWith('runtime:') || path.endsWith('.rt.json');
}

Types.register(RenderTexture, 'RenderTexture', 'userdata', { fileExt: '.rt.json' });
