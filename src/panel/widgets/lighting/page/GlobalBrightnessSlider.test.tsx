import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalBrightnessSlider } from './GlobalBrightnessSlider';

// The master slider's label carries a sun that opens a popover: the lighting
// follow switch, the schedule's status and a way into the schedule editor.

const api = vi.hoisted(() => ({
  fetchGlobalBrightness: vi.fn(),
  setGlobalBrightness: vi.fn().mockResolvedValue(null),
  fetchBrightnessSchedule: vi.fn(),
  setBrightnessSchedule: vi.fn().mockResolvedValue(null),
  fetchIdleDim: vi.fn().mockResolvedValue(null),
  setIdleDim: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../../../api/lighting', () => api);
vi.mock('../../../../hooks/useMultiplexSocket', () => ({ useTopicCallback: () => {} }));
vi.mock('../../../../lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
  }),
}));

const schedule = (enabled: boolean, level: number) => ({
  enabled,
  // A flat curve, so the level is the same whatever the wall clock says.
  points: [{ hour: 0, brightness: level }, { hour: 12, brightness: level }],
  defaults: [],
  sunShift: true,
  location: null,
  sun: { status: 'no-location', date: '2026-03-05', sunriseMin: null, sunsetMin: null, sunPoints: [], resolvedLocation: null },
});

describe('GlobalBrightnessSlider schedule marker', () => {
  beforeEach(() => {
    api.fetchGlobalBrightness.mockReset().mockResolvedValue({ value: 0.8 });
    api.fetchBrightnessSchedule.mockReset();
  });

  it('offers the schedule while it is off and opens the editor from the popover', async () => {
    api.fetchBrightnessSchedule.mockResolvedValue(schedule(false, 40));
    render(<GlobalBrightnessSlider serviceOnline />);
    const marker = await screen.findByRole('button', { name: 'lighting.schedule.marker.title' });
    expect(marker).not.toHaveAttribute('data-active');

    fireEvent.pointerEnter(marker);
    await waitFor(() => expect(screen.getByText('lighting.schedule.follow.notFollowing')).toBeInTheDocument());

    // Default prevented: the press leaves focus where it was.
    expect(fireEvent.mouseDown(marker)).toBe(false);
    fireEvent.click(marker);
    expect(await screen.findByText('lighting.schedule.now.off')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'lighting.schedule.follow.label' })).toBeDisabled();

    fireEvent.click(screen.getByText('lighting.schedule.follow.edit'));
    expect(await screen.findByText('lighting.schedule.enable.label')).toBeInTheDocument();
  });

  it('turns the schedule on from the popover', async () => {
    api.fetchBrightnessSchedule.mockResolvedValue(schedule(false, 40));
    render(<GlobalBrightnessSlider serviceOnline />);
    fireEvent.click(await screen.findByRole('button', { name: 'lighting.schedule.marker.title' }));
    fireEvent.click(await screen.findByText('lighting.schedule.follow.turnOn'));
    await waitFor(() => expect(api.setBrightnessSchedule).toHaveBeenCalledWith(expect.objectContaining({ enabled: true })));
  });

  it('accents the sun and states the level while the schedule is on and lighting follows', async () => {
    api.fetchBrightnessSchedule.mockResolvedValue(schedule(true, 40));
    render(<GlobalBrightnessSlider serviceOnline />);
    const marker = await screen.findByRole('button', { name: 'lighting.schedule.marker.title' });
    await waitFor(() => expect(marker).toHaveAttribute('data-active'));

    fireEvent.pointerEnter(marker);
    await waitFor(() => expect(screen.getByText('lighting.schedule.follow.following')).toBeInTheDocument());
    fireEvent.click(marker);
    expect(await screen.findByText('lighting.schedule.status.steady:{"level":40}')).toBeInTheDocument();
  });

  it('uses the sun curve instead of the user points while the shift applies', async () => {
    api.fetchBrightnessSchedule.mockResolvedValue({
      ...schedule(true, 90),
      sun: {
        status: 'ok', date: '2026-03-05', sunriseMin: 420, sunsetMin: 1140, resolvedLocation: null,
        sunPoints: [{ min: 0, brightness: 25 }, { min: 720, brightness: 25 }],
      },
    });
    render(<GlobalBrightnessSlider serviceOnline />);
    const marker = await screen.findByRole('button', { name: 'lighting.schedule.marker.title' });
    await waitFor(() => expect(marker).toHaveAttribute('data-active'));
    fireEvent.click(marker);
    expect(await screen.findByText('lighting.schedule.status.steady:{"level":25}')).toBeInTheDocument();
  });

  it('drops the accent when lighting stops following', async () => {
    api.fetchBrightnessSchedule.mockResolvedValue(schedule(true, 100));
    render(<GlobalBrightnessSlider serviceOnline />);
    const marker = await screen.findByRole('button', { name: 'lighting.schedule.marker.title' });
    await waitFor(() => expect(marker).toHaveAttribute('data-active'));
    // The service echoes the new switch back with the full state.
    api.setBrightnessSchedule.mockImplementationOnce(async (body: { lightingFollows?: boolean }) => (
      { ...schedule(true, 100), lightingFollows: body.lightingFollows }
    ));
    fireEvent.click(marker);
    fireEvent.click(await screen.findByRole('switch', { name: 'lighting.schedule.follow.label' }));
    await waitFor(() => expect(api.setBrightnessSchedule).toHaveBeenCalledWith(expect.objectContaining({ lightingFollows: false })));
    await waitFor(() => expect(marker).not.toHaveAttribute('data-active'));
  });

  it('keeps the label click and the accessible name on the range, not the clock', async () => {
    api.fetchBrightnessSchedule.mockResolvedValue(schedule(true, 40));
    render(<GlobalBrightnessSlider serviceOnline />);
    await screen.findByRole('button', { name: 'lighting.schedule.marker.title' });

    // The stacked slider is a <label>: a real <button> in it would become the
    // labelled control and swallow clicks on the label text.
    fireEvent.click(screen.getByText('lighting.settings.brightnessLabel'));
    expect(screen.queryByText('lighting.schedule.enable.label')).toBeNull();
    expect(screen.getByRole('slider', { name: 'lighting.settings.brightnessLabel' })).toBeInTheDocument();
  });
});

describe('GlobalBrightnessSlider history hooks', () => {
  beforeEach(() => {
    api.fetchGlobalBrightness.mockReset().mockResolvedValue({ value: 0.8 });
    api.fetchBrightnessSchedule.mockReset().mockResolvedValue(null);
    api.setGlobalBrightness.mockClear();
  });

  it('starts an edit before the value changes, once per drag, and ends it on commit', async () => {
    const onEditStart = vi.fn();
    const onEditEnd = vi.fn();
    render(<GlobalBrightnessSlider serviceOnline onEditStart={onEditStart} onEditEnd={onEditEnd} />);
    const range = await screen.findByRole('slider', { name: 'lighting.settings.brightnessLabel' });
    fireEvent.change(range, { target: { value: '60' } });
    fireEvent.change(range, { target: { value: '50' } });
    expect(onEditStart).toHaveBeenCalledTimes(2);
    fireEvent.keyUp(range, { key: 'ArrowLeft' });
    await waitFor(() => expect(onEditEnd).toHaveBeenCalledTimes(1));
  });

  it('shows a value pushed from outside at once, even right after a local edit', async () => {
    const { rerender } = render(<GlobalBrightnessSlider serviceOnline />);
    const range = await screen.findByRole('slider', { name: 'lighting.settings.brightnessLabel' });
    fireEvent.change(range, { target: { value: '60' } });
    rerender(<GlobalBrightnessSlider serviceOnline syncTo={{ percent: 80, nonce: 1 }} />);
    await waitFor(() => expect((screen.getByRole('slider', { name: 'lighting.settings.brightnessLabel' }) as HTMLInputElement).value).toBe('80'));
  });

  it('a key-up that followed no change records nothing', async () => {
    const onEditStart = vi.fn();
    const onEditEnd = vi.fn();
    render(<GlobalBrightnessSlider serviceOnline onEditStart={onEditStart} onEditEnd={onEditEnd} />);
    const range = await screen.findByRole('slider', { name: 'lighting.settings.brightnessLabel' });
    fireEvent.keyUp(range, { code: 'KeyZ', ctrlKey: true, metaKey: true });
    fireEvent.keyUp(range, { key: 'Tab' });
    await new Promise(r => setTimeout(r, 20));
    expect(onEditStart).not.toHaveBeenCalled();
    expect(api.setGlobalBrightness).not.toHaveBeenCalled();
  });
});
