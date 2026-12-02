// Image work the core does for extensions, so large pixel data never passes through them:
// cutting a map into tiles, and painting parts of a tile black (fog).
import sharp, { type Sharp } from 'sharp';
import type { Assets } from './assets.ts';

export interface Tile { col: number; row: number; x: number; y: number; w: number; h: number; asset: string }
export interface Rect { x: number; y: number; w: number; h: number }

export class Images {
  constructor(private assets: Assets) {}

  private load(hash: string) {
    const a = this.assets.get(hash);
    if (!a) throw new Error('no such image: ' + hash);
    return a;
  }

  private encode(img: Sharp, type: string) {
    return (type === 'image/png' ? img.png() : img.jpeg({ quality: 90 })).toBuffer();
  }

  /** Cut an image into size×size tiles (edge tiles are smaller). Each tile becomes an asset. */
  async tile(hash: string, size: number): Promise<{ width: number; height: number; tiles: Tile[] }> {
    const a = this.load(hash);
    const { data, info } = await sharp(a.buf, { limitInputPixels: 10000 * 10000 }).rotate().raw().toBuffer({ resolveWithObject: true });
    const raw = { raw: { width: info.width, height: info.height, channels: info.channels } };
    const out = a.type === 'image/png' ? 'image/png' : 'image/jpeg';
    // Tiles are encoded in parallel on libvips' threads; the decoded image is shared, not copied.
    const jobs: Promise<Tile>[] = [];
    for (let row = 0, y = 0; y < info.height; row++, y += size) {
      for (let col = 0, x = 0; x < info.width; col++, x += size) {
        const w = Math.min(size, info.width - x), h = Math.min(size, info.height - y), at = { col, row, x, y, w, h };
        jobs.push(this.encode(sharp(data, raw).extract({ left: x, top: y, width: w, height: h }), out).then(buf => {
          const r = this.assets.put(buf);
          if ('error' in r) throw new Error(r.error);
          return { ...at, asset: r.hash };
        }));
      }
    }
    return { width: info.width, height: info.height, tiles: await Promise.all(jobs) };
  }

  /** A copy of the image with the given rectangles (image pixel coordinates) painted solid black. */
  async mask(hash: string, rects: Rect[]): Promise<string> {
    const a = this.load(hash);
    const img = sharp(a.buf);
    const { width = 0, height = 0 } = await img.metadata();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects
      .map(r => `<rect x="${Math.floor(r.x)}" y="${Math.floor(r.y)}" width="${Math.ceil(r.w)}" height="${Math.ceil(r.h)}" fill="#000"/>`).join('')}</svg>`;
    // Flatten first so no hidden pixel survives in an alpha channel.
    const buf = await this.encode(img.flatten({ background: '#000' }).composite([{ input: Buffer.from(svg), blend: 'over' }]), a.type === 'image/png' ? 'image/png' : 'image/jpeg');
    const r = this.assets.put(buf);
    if ('error' in r) throw new Error(r.error);
    return r.hash;
  }
}
