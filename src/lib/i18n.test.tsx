import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLocaleLoader } from './i18n';
import type { Language } from './settings';

type Strings = Record<string, string>;

function deferred() {
  let resolve!: (value: { default: Strings }) => void;
  const promise = new Promise<{ default: Strings }>(r => { resolve = r; });
  return { promise, resolve };
}

describe('useLocaleLoader', () => {
  it('ignores an earlier language load that settles after the current one', async () => {
    const en = deferred();
    const pt = deferred();
    const loaders = { '../locales/en.json': () => en.promise, '../locales/pt-BR.json': () => pt.promise };
    const applied: Strings[] = [];
    const apply = (strings: Strings) => { applied.push(strings); };
    const { rerender } = renderHook(({ language }: { language: Language }) => useLocaleLoader(language, loaders, apply), {
      initialProps: { language: 'en' as Language },
    });
    rerender({ language: 'pt-BR' });
    await act(async () => { pt.resolve({ default: { greeting: 'Olá' } }); });
    await act(async () => { en.resolve({ default: { greeting: 'Hello' } }); });
    expect(applied).toEqual([{ greeting: 'Olá' }]);
  });

  it('applies the load of the language that stays current', async () => {
    const en = deferred();
    const loaders = { '../locales/en.json': () => en.promise };
    const applied: Strings[] = [];
    const apply = (strings: Strings) => { applied.push(strings); };
    renderHook(() => useLocaleLoader('en', loaders, apply));
    await act(async () => { en.resolve({ default: { greeting: 'Hello' } }); });
    expect(applied).toEqual([{ greeting: 'Hello' }]);
  });

  it('does not apply a load that settles after unmount', async () => {
    const en = deferred();
    const loaders = { '../locales/en.json': () => en.promise };
    const applied: Strings[] = [];
    const apply = (strings: Strings) => { applied.push(strings); };
    const { unmount } = renderHook(() => useLocaleLoader('en', loaders, apply));
    unmount();
    await act(async () => { en.resolve({ default: { greeting: 'Hello' } }); });
    expect(applied).toEqual([]);
  });

  it('applies only the last of three rapid switches, whatever order the loads settle in', async () => {
    const en = deferred();
    const pt = deferred();
    const de = deferred();
    const loaders = { '../locales/en.json': () => en.promise, '../locales/pt-BR.json': () => pt.promise, '../locales/de.json': () => de.promise };
    const applied: Strings[] = [];
    const apply = (strings: Strings) => { applied.push(strings); };
    const { rerender } = renderHook(({ language }: { language: Language }) => useLocaleLoader(language, loaders, apply), {
      initialProps: { language: 'en' as Language },
    });
    rerender({ language: 'pt-BR' });
    rerender({ language: 'de' });
    await act(async () => { de.resolve({ default: { greeting: 'Hallo' } }); });
    await act(async () => { pt.resolve({ default: { greeting: 'Olá' } }); });
    await act(async () => { en.resolve({ default: { greeting: 'Hello' } }); });
    expect(applied).toEqual([{ greeting: 'Hallo' }]);
  });

  it('keeps the current strings and logs when a load fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loaders = { '../locales/en.json': () => Promise.reject(new Error('offline')) };
    const applied: Strings[] = [];
    const apply = (strings: Strings) => { applied.push(strings); };
    renderHook(() => useLocaleLoader('en', loaders, apply));
    await act(async () => { await Promise.resolve(); });
    expect(applied).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
