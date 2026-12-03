// Image work the core does for extensions, so large pixel data never passes through them:
// cutting a map into tiles, and painting parts of a tile black (fog).
import sharp, { type Sharp } from 'sharp';
import type { Assets } from './assets.ts';

/** x, y, w, h in the full image's pixels; scale: the tile image's pixels per full-image pixel (1, or the overview's). */
export interface Tile { col: number; row: number; x: number; y: number; w: number; h: number; asset: string; scale: number }
/** How far (in a downscaled tile's own pixels) resampling mixes neighbouring pixels: masks on such tiles reach this much further. */
export const RESAMPLE_REACH = 4;
/**
 * A JPEG tile was compressed with the hidden pixels still in it: every 16×16 block (8×8 for brightness,
 * 16×16 for colour at 4:2:0) that holds a hidden pixel carries traces of it, and decoding smooths colour
 * one pixel across block edges. Masks on JPEG tiles cover such blocks whole, and one pixel more.
 */
export const JPEG_BLOCK = 16;
export interface Rect { x: number; y: number; w: number; h: number }

export class Images {
  constructor(private assets: Assets) {}

  private load(hash: string) {
    const a = this.assets.get(hash);
    if (!a) throw new Error('no such image: ' + hash);
    if (!a.type.startsWith('image/')) throw new Error('not an image: ' + hash);
    return a;
  }

  private encode(img: Sharp, type: string) {
    return (type === 'image/png' ? img.png() : img.jpeg({ quality: 90 })).toBuffer();
  }

  /**
   * Cut an image into size×size tiles (edge tiles are smaller). Each tile becomes an asset.
   * overview: also cut a downscaled copy (e.g. 0.25), for viewing the whole map without loading every
   * full tile. Each overview tile is shrunk from its own region only, so no pixel from outside a tile
   * leaks into it (a fog rule can judge it by its rectangle). overviewAbove: only for images wider or
   * taller than this.
   */
  async tile(hash: string, size: number, opts: { overview?: number; overviewAbove?: number } = {}): Promise<{ width: number; height: number; tiles: Tile[] }> {
    const a = this.load(hash);
    const { data, info } = await sharp(a.buf, { limitInputPixels: 10000 * 10000 }).rotate().raw().toBuffer({ resolveWithObject: true });
    const raw = { raw: { width: info.width, height: info.height, channels: info.channels } };
    const out = a.type === 'image/png' ? 'image/png' : 'image/jpeg';
    // Tiles are encoded in parallel on libvips' threads; the decoded image is shared, not copied.
    const jobs: Promise<Tile>[] = [];
    for (let row = 0, y = 0; y < info.height; row++, y += size) {
      for (let col = 0, x = 0; x < info.width; col++, x += size) {
        const w = Math.min(size, info.width - x), h = Math.min(size, info.height - y), at = { col, row, x, y, w, h, scale: 1 };
        jobs.push(this.encode(sharp(data, raw).extract({ left: x, top: y, width: w, height: h }), out).then(buf => {
          const r = this.assets.put(buf);
          if ('error' in r) throw new Error(r.error);
          return { ...at, asset: r.hash };
        }));
      }
    }
    const s = opts.overview;
    if (s && s > 0 && s < 1 && Math.max(info.width, info.height) > (opts.overviewAbove ?? 0)) {
      const span = Math.round(size / s); // full-image pixels per overview tile
      for (let row = 0, y = 0; y < info.height; row++, y += span) {
        for (let col = 0, x = 0; x < info.width; col++, x += span) {
          const w = Math.min(span, info.width - x), h = Math.min(span, info.height - y), at = { col, row, x, y, w, h, scale: s };
          const img = sharp(data, raw).extract({ left: x, top: y, width: w, height: h }).resize(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)), { kernel: 'lanczos3' });
          jobs.push(this.encode(img, out).then(buf => {
            const r = this.assets.put(buf);
            if ('error' in r) throw new Error(r.error);
            return { ...at, asset: r.hash };
          }));
        }
      }
    }
    return { width: info.width, height: info.height, tiles: await Promise.all(jobs) };
  }

  /**
   * A copy of a tile with the given rectangles painted solid black. Rectangles are in full-image pixels
   * relative to the tile's corner; `scale` is the tile's (see Tile). Each rectangle reaches as far as the
   * hidden pixels left traces: RESAMPLE_REACH further on a downscaled tile, whole JPEG_BLOCKs on a JPEG one.
   */
  async mask(hash: string, rects: Rect[], scale = 1): Promise<string> {
    const a = this.load(hash);
    const img = sharp(a.buf);
    const { width = 0, height = 0 } = await img.metadata();
    const m = scale < 1 ? RESAMPLE_REACH : 0, jpeg = a.type !== 'image/png';
    const down = (v: number) => jpeg ? Math.floor(v / JPEG_BLOCK) * JPEG_BLOCK - 1 : v, up = (v: number) => jpeg ? Math.ceil(v / JPEG_BLOCK) * JPEG_BLOCK + 1 : v;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects.map(r => {
      const x0 = Math.max(0, down(Math.floor(r.x * scale) - m)), y0 = Math.max(0, down(Math.floor(r.y * scale) - m));
      const x1 = Math.min(width, up(Math.ceil((r.x + r.w) * scale) + m)), y1 = Math.min(height, up(Math.ceil((r.y + r.h) * scale) + m));
      return `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="#000"/>`;
    }).join('')}</svg>`;
    // Flatten first so no hidden pixel survives in an alpha channel.
    const buf = await this.encode(img.flatten({ background: '#000' }).composite([{ input: Buffer.from(svg), blend: 'over' }]), a.type === 'image/png' ? 'image/png' : 'image/jpeg');
    const r = this.assets.put(buf);
    if ('error' in r) throw new Error(r.error);
    return r.hash;
  }
}
