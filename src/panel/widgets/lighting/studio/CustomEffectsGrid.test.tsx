import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CustomEffectsGrid, SavedEffectSections } from './CustomEffectsGrid';
import { makeBlock } from './studioCompiler';

const toastPush = vi.hoisted(() => vi.fn());
vi.mock('../../../../components/common/Toast/Toast', () => ({ useToastSafe: () => ({ push: toastPush }) }));
const deleteEffectMock = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../../../../lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../../hooks/useEffectThumbnail', () => ({ useEffectThumbnail: () => null }));
const still = vi.fn((recipe: { speed: number }) => `data:still-${recipe.speed}`);
vi.mock('./recipePreview', () => ({ renderRecipeStill: (r: { speed: number }) => still(r) }));
vi.mock('./studioLibrary', async importOriginal => ({
  isDownloaded: (await importOriginal<typeof import('./studioLibrary')>()).isDownloaded,
  isMarketCopy: (await importOriginal<typeof import('./studioLibrary')>()).isMarketCopy,
  isCodeEffect: (await importOriginal<typeof import('./studioLibrary')>()).isCodeEffect,
  migrateLegacyEffects: async () => {},
  deleteEffect: (...args: unknown[]) => deleteEffectMock(...(args as [])),
  useSavedEffects: () => [
    { id: 'fxa', name: 'Alpha', updatedAt: 1, recipe: { v: 1, blocks: [makeBlock('plasma'), makeBlock('palette')], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    { id: 'fxb', name: 'Beta', updatedAt: 1, recipe: { v: 1, blocks: [makeBlock('rings'), makeBlock('palette')], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    { id: 'fxm', name: 'Gamma', updatedAt: 1, marketId: 'L1', marketAuthor: 'Someone', recipe: { v: 1, blocks: [makeBlock('rings'), makeBlock('palette')], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    { id: 'fxp', name: 'Delta', updatedAt: 1, marketId: 'L2', marketAuthor: 'Me', recipe: { v: 1, blocks: [makeBlock('rings'), makeBlock('palette')], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    { id: 'fxd', name: 'Epsilon', updatedAt: 1, marketId: 'L3', marketAuthor: 'Me', downloaded: true, recipe: { v: 1, blocks: [makeBlock('rings'), makeBlock('palette')], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    { id: 'wmcode', name: 'Wingman Beacon', updatedAt: 1, recipe: { v: 1, kind: 'code', params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    { id: 'wmnew', name: 'Wingman Newer', updatedAt: 9, recipe: { v: 1, kind: 'code', params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    { id: 'fxo', name: 'Zeta', updatedAt: 1, marketId: 'L4', marketAuthor: 'Someone', downloaded: false, recipe: { v: 1, blocks: [makeBlock('rings'), makeBlock('palette')], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
  ],
}));

describe('edit button', () => {
  it('opens the Studio on a Studio effect and routes a code effect to the Wingman handler', () => {
    const onEditStudio = vi.fn();
    const onEditCode = vi.fn();
    render(<SavedEffectSections effect={null} query="alp" username="me" onSelect={() => {}} onEditStudio={onEditStudio} onEditCode={onEditCode} />);
    fireEvent.click(screen.getByRole('button', { name: 'lighting.effects.editInStudio' }));
    expect(onEditStudio).toHaveBeenCalledWith('fxa');
    expect(onEditCode).not.toHaveBeenCalled();
  });

  it('sends a code effect to Wingman, labeled for Wingman, without selecting the card', () => {
    const onEditStudio = vi.fn();
    const onEditCode = vi.fn();
    const onSelect = vi.fn();
    render(<SavedEffectSections effect={null} query="beacon" username="me" onSelect={onSelect} onEditStudio={onEditStudio} onEditCode={onEditCode} />);
    fireEvent.click(screen.getByRole('button', { name: 'lighting.effects.editWithWingman' }));
    expect(onEditCode).toHaveBeenCalledWith(expect.objectContaining({ id: 'wmcode', name: 'Wingman Beacon' }));
    expect(onEditStudio).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows no code-effect button without a Wingman handler, and none at all without handlers', () => {
    const { unmount } = render(<SavedEffectSections effect={null} query="" username="me" onSelect={() => {}} onEditStudio={() => {}} />);
    expect(screen.queryByRole('button', { name: 'lighting.effects.editWithWingman' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'lighting.effects.editInStudio' }).length).toBeGreaterThan(0);
    unmount();
    render(<SavedEffectSections effect={null} query="" username="me" onSelect={() => {}} />);
    expect(screen.queryByRole('button', { name: /lighting\.effects\.edit/ })).toBeNull();
  });

  it('offers the Studio edit on Marketplace copies too, since the Studio opens them', () => {
    render(<SavedEffectSections effect={null} query="gamma" username="me" onSelect={() => {}} onEditStudio={() => {}} />);
    expect(screen.getByRole('button', { name: 'lighting.effects.editInStudio' })).toBeInTheDocument();
  });

  it('lists only the Studio effects for kind studio, only code effects for kind code', () => {
    const { unmount } = render(<SavedEffectSections effect={null} query="" kind="studio" username="me" onSelect={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Wingman Beacon' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeInTheDocument();
    unmount();
    render(<SavedEffectSections effect={null} query="" kind="code" username="me" onSelect={() => {}} />);
    expect(screen.getByRole('button', { name: 'Wingman Beacon' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Alpha' })).toBeNull();
  });
});

describe('badge beside the edit button', () => {
  const badgeClass = () => screen.getByTestId('effect-published-badge').className;

  it('moves a published badge off the pencil only on tiles that have one', () => {
    const { unmount } = render(<SavedEffectSections effect={null} query="delta" username="me" onSelect={() => {}} onEditStudio={() => {}} />);
    expect(badgeClass()).toMatch(/publishedBadgeBesideEdit/);
    unmount();
    render(<SavedEffectSections effect={null} query="delta" username="me" onSelect={() => {}} />);
    expect(badgeClass()).not.toMatch(/publishedBadgeBesideEdit/);
  });
});

describe('Lighting tab options', () => {
  it('lists code effects newest saved first, and drops the tile delete X when asked', () => {
    const { container } = render(<SavedEffectSections effect={null} query="" kind="code" newestFirst noCardDelete onSelect={() => {}} />);
    expect(container.querySelectorAll('[data-effect-key]')).toHaveLength(2);
    expect(Array.from(container.querySelectorAll('[data-effect-key]')).map(n => n.getAttribute('data-effect-key'))).toEqual(['custom:wmnew', 'custom:wmcode']);
    expect(screen.queryByRole('button', { name: 'lighting.studio.delete' })).toBeNull();
  });

  it('keeps the tile delete X by default', () => {
    render(<SavedEffectSections effect={null} query="beacon" kind="code" onSelect={() => {}} />);
    expect(screen.getByRole('button', { name: 'lighting.studio.delete' })).toBeInTheDocument();
  });

  it('replaces the top-left edit button with rename when given onRename, using renameAriaLabel or a non-Wingman default', () => {
    const onRename = vi.fn();
    const onSelect = vi.fn();
    const { unmount } = render(<SavedEffectSections effect={null} query="beacon" kind="code" onSelect={onSelect} onRename={onRename} renameAriaLabel="Custom Rename" />);
    const rename = screen.getByRole('button', { name: 'Custom Rename' });
    expect(rename).toHaveAttribute('data-card-delete', 'hover');
    expect(screen.getByRole('button', { name: 'lighting.studio.delete' })).toHaveAttribute('data-card-delete', 'hover');
    expect(screen.queryByRole('button', { name: 'lighting.effects.editWithWingman' })).toBeNull();
    fireEvent.click(rename);
    expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ id: 'wmcode', name: 'Wingman Beacon' }));
    expect(onSelect).not.toHaveBeenCalled();
    unmount();

    // Without renameAriaLabel, falls back to the shared lighting rename key, never a wingman.* key.
    render(<SavedEffectSections effect={null} query="beacon" kind="code" onSelect={onSelect} onRename={onRename} />);
    expect(screen.getByRole('button', { name: 'lighting.devices.rename' })).toBeInTheDocument();
  });

  it('renders a caller-supplied items list in its exact order', () => {
    const ordered = [
      { id: 'wmcode', name: 'Wingman Beacon', updatedAt: 1, marketId: null, marketAuthor: null, downloaded: null, recipe: { v: 1 as const, kind: 'code' as const, params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
      { id: 'wmnew', name: 'Wingman Newer', updatedAt: 9, marketId: null, marketAuthor: null, downloaded: null, recipe: { v: 1 as const, kind: 'code' as const, params: [], speed: 50, hue: 0, saturation: 1, contrast: 1 } },
    ];
    const { container } = render(<CustomEffectsGrid effect={null} query="" kind="code" items={ordered} onSelect={() => {}} />);
    expect(Array.from(container.querySelectorAll('[data-effect-key]')).map(n => n.getAttribute('data-effect-key'))).toEqual(['custom:wmcode', 'custom:wmnew']);
  });

  it('shows an error toast and skips onDeleted when deleting an effect fails', async () => {
    toastPush.mockClear();
    deleteEffectMock.mockResolvedValueOnce(false);
    const onDeleted = vi.fn();
    render(<CustomEffectsGrid effect={null} query="" username="me" onSelect={() => {}} onCreate={() => {}} onDeleted={onDeleted} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.studio.delete' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.studio.delete' }).at(-1)!);
    await waitFor(() => expect(toastPush).toHaveBeenCalledWith({ title: 'lighting.studio.deleteFailed' }));
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe('CustomEffectsGrid', () => {
  it('selects an effect by its custom key on click instead of opening the editor', () => {
    const onSelect = vi.fn();
    const onCreate = vi.fn();
    render(<CustomEffectsGrid effect={null} query="" onSelect={onSelect} onCreate={onCreate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Beta' }));
    expect(onSelect).toHaveBeenCalledWith('custom:fxb');
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('opens the editor only from the create tile', () => {
    const onCreate = vi.fn();
    render(<CustomEffectsGrid effect={null} query="" onSelect={() => {}} onCreate={onCreate} />);
    fireEvent.click(screen.getByRole('button', { name: /lighting\.studio\.create/ }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it('filters by name', () => {
    render(<CustomEffectsGrid effect={null} query="alp" onSelect={() => {}} onCreate={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Beta' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeInTheDocument();
  });

  const sectionOf = (name: string) =>
    screen.getByRole('button', { name }).closest('[data-pick]')?.parentElement?.parentElement?.textContent ?? '';

  it('lists your own effects and your Marketplace copies together under Custom', () => {
    render(<SavedEffectSections effect={null} query="" username="me" onSelect={() => {}} />);
    expect(screen.getAllByText('lighting.category.custom')).toHaveLength(1);
    expect(screen.queryByText('lighting.category.marketplace')).toBeNull();
    for (const name of ['Alpha', 'Delta', 'Gamma', 'Epsilon', 'Zeta']) expect(sectionOf(name)).toContain('lighting.category.custom');
  });

  it('shows the Studio every effect in one grid with no section header', () => {
    render(<CustomEffectsGrid effect={null} query="" username="me" onSelect={() => {}} onCreate={() => {}} />);
    expect(screen.queryByText('lighting.category.custom')).toBeNull();
    for (const name of ['Alpha', 'Gamma', 'Epsilon']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });

  it('credits the author on a Marketplace copy, by the recorded downloaded flag over the author', () => {
    render(<CustomEffectsGrid effect={null} query="" username="me" onSelect={() => {}} onCreate={() => {}} />);
    const copied = screen.getAllByTestId('effect-copied-badge').map(b => b.closest('[data-effect-key]')?.getAttribute('data-effect-key'));
    expect(copied.sort()).toEqual(['custom:fxd', 'custom:fxm']);
  });

  it('signed out, credits only effects recorded as copies, never your own older listings', () => {
    render(<CustomEffectsGrid effect={null} query="" username={null} onSelect={() => {}} onCreate={() => {}} />);
    const copied = screen.getAllByTestId('effect-copied-badge').map(b => b.closest('[data-effect-key]')?.getAttribute('data-effect-key'));
    expect(copied).toEqual(['custom:fxd']);
  });

  it('badges only the effects you published, not downloads', () => {
    render(<CustomEffectsGrid effect={null} query="" username="me" onSelect={() => {}} onCreate={() => {}} />);
    const badged = screen.getAllByTestId('effect-published-badge').map(b => b.closest('[data-effect-key]')?.getAttribute('data-effect-key'));
    expect(badged.sort()).toEqual(['custom:fxo', 'custom:fxp']);
  });

  it('names the neighbor of a deleted effect, the one before it when it was last', async () => {
    const onDeleted = vi.fn();
    render(<CustomEffectsGrid effect={null} query="" username="me" onSelect={() => {}} onCreate={() => {}} onDeleted={onDeleted} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.studio.delete' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'lighting.studio.delete' }).at(-1)!);
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    const [deleted, next] = onDeleted.mock.calls[0];
    expect(deleted).toBe('fxa');
    expect(next).toBe('fxb');
  });

  it('shows a new draft at once and re-renders its tile as the recipe changes', async () => {
    vi.useFakeTimers();
    try {
      const recipe = { v: 1 as const, blocks: [makeBlock('solid'), makeBlock('palette')], speed: 50, hue: 0, saturation: 1, contrast: 1 };
      const { rerender, container } = render(
        <CustomEffectsGrid effect={null} query="" draft={{ id: null, recipe }} onSelect={() => {}} onCreate={() => {}} />,
      );
      await act(async () => { vi.advanceTimersByTime(0); });
      expect(container.querySelector('img[src="data:still-50"]')).not.toBeNull();
      rerender(<CustomEffectsGrid effect={null} query="" draft={{ id: null, recipe: { ...recipe, speed: 20 } }} onSelect={() => {}} onCreate={() => {}} />);
      await act(async () => { vi.advanceTimersByTime(500); });
      expect(container.querySelector('img[src="data:still-20"]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws an open saved effect from its unsaved recipe', async () => {
    vi.useFakeTimers();
    try {
      const recipe = { v: 1 as const, blocks: [makeBlock('solid'), makeBlock('palette')], speed: 7, hue: 0, saturation: 1, contrast: 1 };
      render(<CustomEffectsGrid effect="custom:fxb" query="" draft={{ id: 'fxb', recipe }} onSelect={() => {}} onCreate={() => {}} />);
      await act(async () => { vi.advanceTimersByTime(0); });
      expect(screen.getByRole('button', { name: 'Beta' }).querySelector('img')?.getAttribute('src')).toBe('data:still-7');
      expect(screen.getByRole('button', { name: 'Alpha' }).querySelector('img')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
