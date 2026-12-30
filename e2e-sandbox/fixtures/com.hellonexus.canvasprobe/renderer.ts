// Renderer of the Canvas probe fixture: reports its context, decrypts with HKDF + AES-GCM, and fills the canvas green.

import { defineRenderer } from '@hello-nexus/sdk/renderer';

async function cryptoRoundTrip(): Promise<string> {
  try {
    const subtle = crypto.subtle;
    const base = await subtle.importKey('raw', new Uint8Array(32), 'HKDF', false, ['deriveKey']);
    const key = await subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(16), info: new Uint8Array(0) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
    const iv = new Uint8Array(12);
    const sealed = await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode('nexus'));
    return new TextDecoder().decode(await subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed));
  } catch (e) {
    return 'error:' + String((e as Error)?.message ?? e);
  }
}

defineRenderer(async (ctx) => {
  const g = ctx.canvas.getContext('2d');
  const draw = () => {
    if (!g) return;
    g.fillStyle = '#00ff00';
    g.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  };
  draw();
  ctx.onResize(draw);
  ctx.ready();
  ctx.post({ secure: self.isSecureContext, origin: self.origin, crypto: await cryptoRoundTrip() });
});
