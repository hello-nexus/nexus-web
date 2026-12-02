# Canvas renderers

`Canvas` shows a GPU canvas drawn by a renderer module that the app ships. Use it for visuals the component set cannot express: shaders, particle effects, 3D, game scenes.

Rules:

1. The widget owns state and layout. The renderer only draws. Nexus carries no graphics engine: bring your own WebGL code (three.js or hand-written) bundled into `renderer.mjs`.
2. Write the renderer in `renderer.ts` next to `index.tsx`, and import `defineRenderer` from `@hello-nexus/sdk/renderer`. `nexus-app build` bundles it, with everything inlined, into `renderer.mjs`.
3. List the built file in the manifest: `"renderers": ["renderer.mjs"]`. `nexus-app validate` checks it.
4. The widget passes JSON-serializable `props` to the renderer. The renderer gets them in `ctx.props` and again in `onProps` on every change.
5. WebGL only. There is no WebGPU. The renderer worker has `OffscreenCanvas`, WebGL, `createImageBitmap`, `WebAssembly` and `requestAnimationFrame`.
6. The renderer has no network, except `https` GET requests to hosts listed in `capabilities["net.fetch"]` and `blob:` or `data:` URLs.
7. Load bundle files with `ctx.readAsset(path)`. It serves only `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.ico`, `.svg`, `.nxpack` and `.key` files. A `.json`, `.glb` or `.bin` is refused: ship such data inside a `.nxpack` or an image type.
8. Call `ctx.ready()` once the first frame is drawn. The host then reveals the canvas.
9. A hidden renderer gets no frames. Redraw inside `onResize` as well as `onFrame`.
10. `onFrame` runs at most 60 times a second, and at the panel's refresh rate or a streamed panel's frame rate when lower. `dt` is in seconds, capped, and spans skipped ticks.
11. Handle WebGL context loss yourself.
12. On a worker fault the host restarts the renderer once, then shows a load error.
13. `share` lets several mounts of the same renderer (tile and immersive view) share one worker and canvas. Omit it for one renderer per mount.
14. `interactive` forwards pointer and wheel input, only while this mount holds the canvas.

The renderer context:

```ts
interface RendererContext {
  canvas: OffscreenCanvas;
  size: { width: number; height: number; pixelRatio: number };   // CSS px
  props: Record<string, unknown>;
  readAsset(path: string): Promise<ArrayBuffer>;
  post(data: unknown): void;                                      // to the widget's onMessage
  onProps(cb: (props: Record<string, unknown>) => void): void;
  onResize(cb: (size: { width: number; height: number; pixelRatio: number }) => void): void;
  onPointer(cb: (e: CanvasPointerEvent) => void): void;
  onFrame(cb: (dt: number, now: number) => void): void;
  onVisibility(cb: (visible: boolean) => void): void;
  ready(): void;
}
interface CanvasPointerEvent {
  type: 'down' | 'move' | 'up' | 'cancel' | 'wheel';
  pointerId: number; pointerType: string;
  x: number; y: number;           // canvas-relative CSS px
  buttons: number; deltaY?: number; deltaMode?: number;
}
```

A rejected or refused network request inside the renderer rejects with a `TypeError`, and an aborted request rejects with `AbortError`.

Complete example: `hello-canvas` in [Examples](examples.md).
