// A raw #rgb / #rrggbb tone is validated host-side: anything else is rejected, never forwarded into CSS.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

vi.mock('../../api/auth', () => ({ getToken: async () => 'tok', getTokenSync: () => 'tok' }));
vi.mock('../../api/service', () => ({ postService: vi.fn(async () => ({ error: false })) }));

import { Frame, Text, Icon, Slider } from '../ui/components';
import { hexTone, inkOnHex, toneVar, thumbInkVar, textToneVar } from '../ui/tokens';

afterEach(() => cleanup());

describe('hexTone', () => {
  it('normalizes 3 and 6 digit hex to lowercase #rrggbb', () => {
    expect(hexTone('#F80')).toBe('#ff8800');
    expect(hexTone('#10B981')).toBe('#10b981');
  });

  it('rejects anything else', () => {
    for (const bad of ['#ffff', '#12', '#12345', '#1234567', 'ff8800', 'red', '#ggg', '#fff;background:url(x)', '#fff url(x)', ' #fff', '#fff\n', 'rgb(1,2,3)', '', undefined, 5, null]) {
      expect(hexTone(bad)).toBeUndefined();
    }
  });
});

describe('toneVar and friends with a raw color', () => {
  it('passes a valid colour through and falls back for an invalid one', () => {
    expect(toneVar('#F80')).toBe('#ff8800');
    expect(toneVar('#fff;x', 'currentColor')).toBe('currentColor');
    expect(textToneVar('#abc')).toBe('#aabbcc');
  });

  it('keeps the named tones working', () => {
    expect(toneVar('accent')).toContain('--accent');
  });

  it('picks the ink with the higher contrast', () => {
    expect(inkOnHex('#ffffff')).toBe('#000');
    expect(inkOnHex('#ffff00')).toBe('#000');
    expect(inkOnHex('#000000')).toBe('#fff');
    expect(inkOnHex('#1e3a8a')).toBe('#fff');
    expect(thumbInkVar('#ffffff')).toBe('#000');
    expect(thumbInkVar('#000')).toBe('#fff');
  });
});

describe('rendering a raw color', () => {
  const frame = (tone: string) => render(<Frame tone={tone} />).container.firstElementChild as HTMLElement;

  it('fills a Frame and re-points the text tokens at a readable ink', () => {
    const light = frame('#ffee00');
    expect(light.style.background).toBe('rgb(255, 238, 0)');
    expect(light.style.getPropertyValue('--text')).toBe('#000');
    cleanup();
    const dark = frame('#102030');
    expect(dark.style.getPropertyValue('--text')).toBe('#fff');
  });

  it('leaves a named-tone Frame without ink overrides', () => {
    expect(frame('accent').style.getPropertyValue('--text')).toBe('');
  });

  it('does not forward an invalid colour into the Frame style', () => {
    const el = frame('#fff;background:url(https://x/y)');
    expect(el.getAttribute('style')).not.toContain('url(');
    expect(el.style.getPropertyValue('--text')).toBe('');
  });

  it('colors Text and Icon', () => {
    const text = render(<Text value="x" tone="#0f0" />).container.firstElementChild as HTMLElement;
    expect(text.style.color).toBe('rgb(0, 255, 0)');
    cleanup();
    const { container } = render(<Icon name="clock" tone="#f00" />);
    expect((container.querySelector('svg') as SVGElement).getAttribute('stroke')).toBe('#ff0000');
  });

  it('colors a Slider fill and picks its thumb ink', () => {
    const el = render(<Slider value={40} min={0} max={100} orientation="bare" tone="#ffee00" trackFill thumbIcon="clock" />)
      .container.querySelector('input[type="range"]') as HTMLInputElement;
    expect(el.style.getPropertyValue('--slider-fill-color')).toBe('#ffee00');
  });
});
