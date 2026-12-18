import type { MediaLyricLine } from './mediaLyrics';
import { useLyricLine } from './mediaLyrics';
import styles from './MediaLyricsLines.module.scss';

interface Props {
  lines: MediaLyricLine[];
  positionMs: number;
  playing: boolean;
  // Rows shown: 1 = current, 2 = current + next, 3 = previous + current + next.
  rows: 1 | 2 | 3;
  className?: string;
}

const BREAK = '♪';

/** Synced lyric rows around the current line; every row keeps its height so the tile never reflows. */
export function MediaLyricsLines({ lines, positionMs, playing, rows, className }: Props) {
  const index = useLyricLine(lines, positionMs, playing);
  const at = (i: number) => (i >= 0 && i < lines.length ? lines[i].text || BREAK : '');
  const slots: { text: string; current: boolean }[] = rows === 3
    ? [{ text: at(index - 1), current: false }, { text: at(index), current: true }, { text: at(index + 1), current: false }]
    : rows === 2
      ? [{ text: at(index), current: true }, { text: at(index + 1), current: false }]
      : [{ text: at(index), current: true }];

  return (
    <div className={`${styles.lyrics} ${className ?? ''}`} data-testid="media-lyrics" aria-live="off">
      {slots.map((slot, i) => (
        <div
          // Keyed by line so the current row's fade replays on each change.
          key={`${index}-${i}`}
          className={slot.current ? styles.current : styles.other}
        >
          {slot.text || ' '}
        </div>
      ))}
    </div>
  );
}
