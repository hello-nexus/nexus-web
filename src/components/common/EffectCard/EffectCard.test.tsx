import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EffectCard } from './EffectCard';

vi.mock('../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('EffectCard', () => {
  it('reveals the edit hint from pointer presence alone, and clears it on leave', () => {
    const { container, rerender } = render(<EffectCard label="a" thumbUrl={null} asDiv onClick={() => {}} />);
    const card = () => container.querySelector('[role="button"]')!;
    fireEvent.pointerEnter(card());
    rerender(<EffectCard label="a" thumbUrl={null} asDiv editHint onClick={() => {}} />);
    expect(card().getAttribute('data-edit-hint-shown')).toBe('true');
    fireEvent.pointerLeave(card());
    expect(card().hasAttribute('data-edit-hint-shown')).toBe(false);
  });

  it('drops the pointer reveal when the layout key changes under a still pointer', () => {
    const { container, rerender } = render(<EffectCard label="a" thumbUrl={null} asDiv editHint layoutKey="0" onClick={() => {}} />);
    fireEvent.pointerEnter(container.querySelector('[role="button"]')!);
    expect(container.querySelector('[data-edit-hint-shown]')).not.toBeNull();
    rerender(<EffectCard label="a" thumbUrl={null} asDiv editHint layoutKey="1" onClick={() => {}} />);
    expect(container.querySelector('[data-edit-hint-shown]')).toBeNull();
  });

  it('does not force the hint without editHint or for touch pointers', () => {
    const { container, rerender } = render(<EffectCard label="a" thumbUrl={null} asDiv onClick={() => {}} />);
    fireEvent.pointerEnter(container.querySelector('[role="button"]')!);
    expect(container.querySelector('[data-edit-hint-shown]')).toBeNull();
    rerender(<EffectCard label="a" thumbUrl={null} asDiv editHint onClick={() => {}} />);
    fireEvent.pointerLeave(container.querySelector('[role="button"]')!);
    fireEvent.pointerEnter(container.querySelector('[role="button"]')!, { pointerType: 'touch' });
    expect(container.querySelector('[data-edit-hint-shown]')).toBeNull();
  });

  it('renders the icon-only edit hint only when asked', () => {
    const { container, rerender } = render(<EffectCard label="a" thumbUrl={null} onClick={() => {}} />);
    expect(container.querySelector('[data-edit-hint-overlay]')).toBeNull();
    rerender(<EffectCard label="a" thumbUrl={null} editHint asDiv onClick={() => {}} />);
    const hint = container.querySelector('[data-edit-hint-overlay]')!;
    expect(hint.textContent).toBe('');
    expect(hint.closest('[role="button"]')).not.toBeNull();
  });

  it('renders an edit button only when given a handler, and clicking it does not select the card', () => {
    const onClick = vi.fn();
    const onEdit = vi.fn();
    const { container, rerender } = render(<EffectCard label="a" thumbUrl={null} asDiv onClick={onClick} />);
    expect(container.querySelector('[data-card-delete]')).toBeNull();
    rerender(<EffectCard label="a" thumbUrl={null} asDiv onClick={onClick} onEdit={onEdit} editAriaLabel="Edit it" />);
    const button = container.querySelector('button[aria-label="Edit it"]')!;
    expect(button.getAttribute('data-card-delete')).toBe('hover');
    fireEvent.click(button);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('drops an image that fails to load for the plain tile, and shows the next one', () => {
    const { container, rerender } = render(<EffectCard label="Glitch Garden" thumbUrl="blob:gone" onClick={() => {}} />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    rerender(<EffectCard label="Glitch Garden" thumbUrl="blob:fresh" onClick={() => {}} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:fresh');
  });

  it('shows a name as given when asked to keep its case', () => {
    const { getByText, rerender } = render(<EffectCard label="vid.mp4" keepCase onClick={() => {}} />);
    expect(getByText('vid.mp4').className).toMatch(/labelAsIs/);
    rerender(<EffectCard label="vid.mp4" onClick={() => {}} />);
    expect(getByText('vid.mp4').className).not.toMatch(/labelAsIs/);
  });

  // An extreme aspect (a tall Y70 or portrait panel) is clamped by the box's max height, and the
  // image fills that box and crops, so it never spills out of the card. jsdom drops aspect-ratio itself.
  it.each([1, 720 / 1280, 734 / 2560, 1600 / 720])('clamps the thumbnail box and crops the image at aspect %s', aspect => {
    const { container } = render(<EffectCard label="a" thumbUrl="blob:x" thumbAspect={aspect} onClick={() => {}} />);
    const img = container.querySelector('img')!;
    expect(img.style.objectFit).toBe('cover');
    expect(img.style.height).toBe('100%');
    expect((img.parentElement as HTMLElement).style.maxHeight).toBe('360px');
  });

  it('clips the thumbnail to a circle only when asked', () => {
    const round = render(<EffectCard label="a" thumbUrl="blob:x" thumbAspect={1} thumbRound onDelete={() => {}} onClick={() => {}} />);
    const img = round.container.querySelector('img')!;
    expect(img.style.borderRadius).toBe('50%');
    // The box itself is not clipped: the delete button in its corner must stay clickable.
    const box = img.parentElement as HTMLElement;
    expect(box.style.borderRadius).toBe('');
    expect(box.style.overflow).toBe('');
    expect(box.querySelector('button[aria-label]')).not.toBeNull();
    round.unmount();
    const square = render(<EffectCard label="a" thumbUrl="blob:x" thumbAspect={1} onClick={() => {}} />);
    expect(square.container.querySelector('img')!.style.borderRadius).toBe('');
  });

  it('a disabled card ignores clicks and keys, as a button or a div', () => {
    const onClick = vi.fn();
    const { getByRole, rerender } = render(<EffectCard label="Glitch Garden" thumbUrl={null} active={false} disabled onClick={onClick} />);
    fireEvent.click(getByRole('button'));
    rerender(<EffectCard label="Glitch Garden" thumbUrl={null} active={false} disabled asDiv onClick={onClick} />);
    fireEvent.click(getByRole('button'));
    fireEvent.keyDown(getByRole('button'), { key: 'Enter' });
    expect(getByRole('button').getAttribute('aria-disabled')).toBe('true');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('stacks an active overlay card above hovered siblings', () => {
    const { container } = render(<EffectCard overlay label="Aurora" thumbUrl={null} active onClick={() => {}} />);
    const card = container.querySelector('button')!;
    expect(card.className).toMatch(/cardOverlay/);
    expect(card.className).toMatch(/cardActive/);

    const css = readFileSync(join(__dirname, 'EffectCard.module.scss'), 'utf8');
    const rule = css.match(/\.cardOverlay\.cardActive\s*\{([^}]*)\}/);
    expect(rule, 'expected .cardOverlay.cardActive rule in EffectCard.module.scss').not.toBeNull();
    expect(rule![1]).toMatch(/position:\s*relative\s*;/);
    expect(rule![1]).toMatch(/z-index:\s*1\s*;/);
  });
});
