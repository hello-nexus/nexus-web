import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './Button';

describe('Button link branch', () => {
  it('keeps data and aria attributes such as the no-rep mark on the anchor', () => {
    render(<Button href="https://example.com" data-assist-no-rep="" aria-label="docs">Docs</Button>);
    const link = screen.getByRole('link', { name: 'docs' });
    expect(link).toHaveAttribute('data-assist-no-rep');
    expect(link).toHaveAttribute('href', 'https://example.com');
  });
});
