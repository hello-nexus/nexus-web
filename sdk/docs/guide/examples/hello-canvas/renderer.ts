import { defineRenderer } from '@hello-nexus/sdk/renderer';

// hue in 0..1 to an RGB triple, enough to tint the clear color without a shader.
function hueToRgb(h: number): [number, number, number] {
  const k = (n: number) => (n + h * 6) % 6;
  const f = (n: number) => 1 - Math.max(0, Math.min(k(n), 4 - k(n), 1));
  return [f(5), f(3), f(1)];
}

defineRenderer((ctx) => {
  const gl = ctx.canvas.getContext('webgl');
  if (!gl) {
    ctx.post({ error: 'webgl unavailable' });
    return;
  }
  let hue = Number(ctx.props.hue ?? 0.6);
  const draw = () => {
    const [r, g, b] = hueToRgb(hue);
    gl.viewport(0, 0, ctx.canvas.width, ctx.canvas.height);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  ctx.onProps((p) => { hue = Number(p.hue ?? hue); draw(); });
  // A hidden renderer gets no frames, so redraw on resize too.
  ctx.onResize(draw);
  draw();
  ctx.ready();
});
