import type { toSvg } from 'html-to-image';

type Options = NonNullable<Parameters<typeof toSvg>[1]>;

// WebKit paints an async-decoded <img> inside an SVG image blank on the first
// draw, and html-to-image marks its canvas and video stand-ins async, so every
// image in the markup is switched to sync. The markup is percent-encoded.
export function forceSyncImageDecoding(svgDataUrl: string): string {
  return svgDataUrl.replace(/decoding%3D%22async%22/g, 'decoding%3D%22sync%22');
}

// html-to-image's toBlob, split so the SVG can be patched before it is drawn.
export async function rasterizeToBlob(
  node: HTMLElement,
  options: Options,
  output: { width: number; height: number },
): Promise<Blob> {
  const html = await import('html-to-image');
  const svg = forceSyncImageDecoding(await html.toSvg(node, options));
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = svg;
  await img.decode();
  // Same frame boundary html-to-image's createImage waits for before drawing.
  await new Promise(resolve => requestAnimationFrame(resolve));
  const canvas = document.createElement('canvas');
  canvas.width = output.width;
  canvas.height = output.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('capture canvas unavailable');
  context.drawImage(img, 0, 0, output.width, output.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
  if (!blob) throw new Error('capture produced no image');
  return blob;
}
