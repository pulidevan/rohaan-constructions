import type { ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';

const WIDTHS = [480, 768, 1080, 1600];

export interface PicData {
  avif: string;
  webp: string;
  jpg: string;
  src: string;
  width: number;
  height: number;
}

/** Responsive widths that never upscale the original. */
export function widthsFor(src: ImageMetadata, max = 1600): number[] {
  const w = WIDTHS.filter((x) => x <= Math.min(src.width, max));
  const top = Math.min(src.width, max);
  if (!w.length || top - w[w.length - 1] > 120) w.push(top);
  return w;
}

/**
 * Builds AVIF + WebP + JPEG srcsets. Used by <Pic> and by pages that need to
 * preload the hero (same parameters → same URLs, so the preload is reused).
 */
export async function buildPic(src: ImageMetadata, opts: { quality?: number; max?: number } = {}): Promise<PicData> {
  const widths = widthsFor(src, opts.max);
  const quality = opts.quality ?? 58;
  const [avif, webp, jpg] = await Promise.all([
    getImage({ src, widths, format: 'avif', quality }),
    getImage({ src, widths, format: 'webp', quality: quality + 12 }),
    getImage({ src, widths, format: 'jpg', quality: quality + 16 }),
  ]);
  const fallback = await getImage({ src, width: widths[Math.min(1, widths.length - 1)], format: 'jpg', quality: quality + 16 });
  return {
    avif: avif.srcSet.attribute,
    webp: webp.srcSet.attribute,
    jpg: jpg.srcSet.attribute,
    src: fallback.src,
    width: src.width,
    height: src.height,
  };
}
