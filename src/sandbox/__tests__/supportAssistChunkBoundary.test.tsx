// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SupportAssistChunkBoundary } from '../ui/SupportAssistChunkBoundary';
import en from '../../locales/en.json';

vi.mock('../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string) => (en as Record<string, string>)[key] ?? key,
  }),
}));

function Throws(): never {
  throw new Error('Failed to fetch dynamically imported module');
}

describe('SupportAssistChunkBoundary', () => {
  it('renders the Remote Assist unavailable notice when the chunk fails to load', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <div>
        <p>sibling</p>
        <SupportAssistChunkBoundary>
          <Throws />
        </SupportAssistChunkBoundary>
      </div>,
    );
    spy.mockRestore();
    expect(screen.getByText(en['assist.error.unavailable'])).toBeTruthy();
    expect(screen.getByText('sibling')).toBeTruthy();
  });

  it('renders children when nothing fails', () => {
    render(
      <SupportAssistChunkBoundary>
        <p>ok</p>
      </SupportAssistChunkBoundary>,
    );
    expect(screen.getByText('ok')).toBeTruthy();
  });
});
