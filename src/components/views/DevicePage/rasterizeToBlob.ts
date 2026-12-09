import type { toSvg } from 'html-to-image';

type Options = NonNullable<Parameters<typeof toSvg>[1]>;

// html-to-image marks every image it fabricates (the stand-ins for canvas and
// video elements) decoding="async". WebKit paints an async-decoded <img> inside
// an SVG image blank on the first draw, so a WebGL or video background was
// missing from exports on macOS while it showed on screen. Sync decoding paints
// it on the first draw. The markup is percent-encoded in the data URL.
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
