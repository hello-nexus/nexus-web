import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider, useLocaleLoader, useTranslation } from './i18n';
import type { Language } from './settings';

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider initialLanguage="en">{children}</I18nProvider>;

describe('t() interpolation', () => {
  it('inserts a value literally, including replacement patterns', async () => {
    const { result } = renderHook(() => useTranslation(), { wrapper });
    await waitFor(() => expect(result.current.t('sdk.confirm.sendKeys', { keys: 'x' })).not.toBe('sdk.confirm.sendKeys'));
    const keys = "$$ $& $` $' $1";
    expect(result.current.t('sdk.confirm.sendKeys', { keys })).toBe(`Press ${keys}`);
  });

  it('does not double-interpolate when a param value contains another placeholder', () => {
    const customWrapper = ({ children }: { children: ReactNode }) => (
      <I18nProvider initialLanguage="en" initialTranslations={{ ask: 'Update "{name}": {request}' }}>
        {children}
      </I18nProvider>
    );
    const { result } = renderHook(() => useTranslation(), { wrapper: customWrapper });
    expect(result.current.t('ask', { name: '{request}', request: 'make it faster' })).toBe('Update "{request}": make it faster');
    expect(result.current.t('ask', { name: '{toString}', request: 'slower' })).toBe('Update "{toString}": slower');
  });
});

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

  it('falls back to English when a non-English load fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const loaders = {
        '../locales/en.json': () => Promise.resolve({ default: { greeting: 'Hello' } }),
        '../locales/de.json': () => Promise.reject(new Error('offline')),
      };
      const applied: Strings[] = [];
      const apply = (strings: Strings) => { applied.push(strings); };
      renderHook(() => useLocaleLoader('de', loaders, apply));
      await waitFor(() => expect(applied).toEqual([{ greeting: 'Hello' }]));
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps the current strings and logs when the English load fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const loaders = { '../locales/en.json': () => Promise.reject(new Error('offline')) };
      const applied: Strings[] = [];
      const apply = (strings: Strings) => { applied.push(strings); };
      renderHook(() => useLocaleLoader('en', loaders, apply));
      await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
      expect(applied).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});
