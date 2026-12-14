import { useEffect, useRef, useState } from 'react';
import { HoverTooltip } from '../../common/HoverTooltip/HoverTooltip';
import styles from './ClippedText.module.scss';

interface ClippedTextProps {
  text: string;
  className?: string;
  /** Wrap at word breaks up to this many lines before the ellipsis; one line by default. */
  lines?: number;
}

/** One line that ends in an ellipsis instead of breaking a word; the full text is on hover only when it was cut. Community text renders as a plain node. */
export function ClippedText({ text, className, lines = 1 }: ClippedTextProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, lines]);
  return (
    <HoverTooltip body={cut ? text : undefined}>
      <span className={styles.wrap}>
        <span ref={ref} className={[styles.clipped, lines > 1 && styles.multi, className].filter(Boolean).join(' ')} style={lines > 1 ? { WebkitLineClamp: lines } : undefined}>{text}</span>
      </span>
    </HoverTooltip>
  );
}
