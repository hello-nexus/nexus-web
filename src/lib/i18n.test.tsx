import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider, useTranslation } from './i18n';

const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider initialLanguage="en">{children}</I18nProvider>;

describe('t() interpolation', () => {
  it('inserts a value literally, including replacement patterns', async () => {
    const { result } = renderHook(() => useTranslation(), { wrapper });
    await waitFor(() => expect(result.current.t('sdk.confirm.sendKeys', { keys: 'x' })).not.toBe('sdk.confirm.sendKeys'));
    const keys = "$$ $& $` $' $1";
    expect(result.current.t('sdk.confirm.sendKeys', { keys })).toBe(`Press ${keys}`);
  });
});
