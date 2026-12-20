import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { MicVocal } from 'lucide-react';
import { IconLabelButton } from '../../../components/common/IconLabelButton/IconLabelButton';
import type { MediaLyricLine } from './mediaLyrics';
import { useLyricLine } from './mediaLyrics';
import styles from './MediaArtLyrics.module.scss';

interface Props {
  // Synced lines for the current song; null hides the button and shows the plain art.
  lines: MediaLyricLine[] | null;
  showLyrics: boolean;
  onToggle?: () => void;
  positionMs: number;
  playing: boolean;
  label: string;
  className?: string;
  children: ReactNode;
}

/** Album art with a lyrics button in its corner; in lyrics view the art fades behind the scrolling lines. */
export function MediaArtLyrics({ lines, showLyrics, onToggle, positionMs, playing, label, className, children }: Props) {
  const lyricsOn = showLyrics && !!lines;
  return (
    <div className={[className, styles.art, lyricsOn && styles.lyricsOn].filter(Boolean).join(' ')} aria-hidden={lines && onToggle ? undefined : 'true'}>
      {children}
      {lyricsOn && lines && <LyricsScroll lines={lines} positionMs={positionMs} playing={playing} />}
      {lines && (onToggle ? (
        <IconLabelButton
          variant="bare"
          className={styles.toggle}
          icon={<MicVocal strokeWidth={1.8} />}
          active={lyricsOn}
          ariaLabel={label}
          onPress={onToggle}
        />
      ) : (
        // Display-only surfaces show the mark; the choice is made in the widget settings.
        <span className={styles.toggle} data-active={lyricsOn ? 'true' : undefined}><MicVocal strokeWidth={1.8} /></span>
      ))}
    </div>
  );
}

const BREAK = '♪';

function LyricsScroll({ lines, positionMs, playing }: { lines: MediaLyricLine[]; positionMs: number; playing: boolean }) {
  const index = useLyricLine(lines, positionMs, playing);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const indexRef = useRef(index);
  indexRef.current = index;

  // Centers the current line; rows wrap, so the offset comes from layout, not a row height.
  // The first placement lands without the slide transition.
  const place = useCallback(() => {
    const box = boxRef.current;
    const list = listRef.current;
    const row = list?.children[Math.max(0, indexRef.current)] as HTMLElement | undefined;
    if (!box || !list || !row) return;
    list.style.transform = `translateY(${Math.round(box.clientHeight / 2 - row.offsetTop - row.offsetHeight / 2)}px)`;
    if (list.dataset.placed !== 'true') {
      // Flushes the untransitioned transform before the transition turns on.
      void list.offsetHeight;
      list.dataset.placed = 'true';
    }
  }, []);
  useLayoutEffect(place, [place, index, lines]);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(place);
    observer.observe(box);
    return () => observer.disconnect();
  }, [place]);

  return (
    <div ref={boxRef} className={styles.scroll} data-testid="media-lyrics">
      <div ref={listRef} className={styles.list}>
        {lines.map((line, i) => (
          <div key={i} className={i === index ? styles.current : styles.line}>{line.text || BREAK}</div>
        ))}
      </div>
    </div>
  );
}
