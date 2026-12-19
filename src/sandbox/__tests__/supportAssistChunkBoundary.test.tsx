// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { SupportAssistChunkBoundary } from '../ui/SupportAssistChunkBoundary';
import { SdkAppIdContext } from '../appIdContext';
import * as reporting from '../../telemetry/appErrorReporting';
import en from '../../locales/en.json';

vi.mock('../../lib/i18n', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string) => (en as Record<string, string>)[key] ?? key,
  }),
}));

function Throws({ message }: { message: string }): never {
  throw new Error(message);
}

class Parent extends Component<{ children: ReactNode }, { caught: string | null }> {
  state = { caught: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { caught: e.message };
  }
  render() {
    return this.state.caught ? <p>parent caught: {this.state.caught}</p> : this.props.children;
  }
}

describe('SupportAssistChunkBoundary', () => {
  let reportSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.restoreAllMocks();
    reportSpy = vi.spyOn(reporting, 'reportAppError').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each([
    'Failed to fetch dynamically imported module: /assets/x.js',
    'error loading dynamically imported module: /assets/x.js',
    'Importing a module script failed.',
  ])('shows the unavailable notice and reports a chunk load failure: %s', (message) => {
    render(
      <SdkAppIdContext.Provider value="com.example.app">
        <Parent>
          <p>sibling</p>
          <SupportAssistChunkBoundary>
            <Throws message={message} />
          </SupportAssistChunkBoundary>
        </Parent>
      </SdkAppIdContext.Provider>,
    );
    expect(screen.getByText(en['assist.error.unavailable'])).toBeTruthy();
    expect(screen.getByText('sibling')).toBeTruthy();
    expect(reportSpy).toHaveBeenCalledWith('com.example.app', 'boundary', expect.any(Error));
  });

  it('propagates any other error to the parent boundary without reporting it here', () => {
    render(
      <Parent>
        <SupportAssistChunkBoundary>
          <Throws message="host bug" />
        </SupportAssistChunkBoundary>
      </Parent>,
    );
    expect(screen.getByText('parent caught: host bug')).toBeTruthy();
    expect(screen.queryByText(en['assist.error.unavailable'])).toBeNull();
    expect(reportSpy).not.toHaveBeenCalled();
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
