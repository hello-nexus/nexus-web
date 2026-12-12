import { useState } from 'react';
import { Pencil, Undo2 } from 'lucide-react';
import { Badge } from '../../../common/Badge/Badge';
import { Button } from '../../../common/Button/Button';
import { PromptModal } from '../../../common/PromptModal/PromptModal';
import { useTranslation } from '../../../../lib/i18n';
import type { ScanItem } from '../../../../api/wingmanScan';
import styles from './Scan.module.scss';

const NOTE_MAX = 200;

interface ScanMarkedProps {
  items: readonly ScanItem[];
  busy: boolean;
  onUnmark: (item: ScanItem) => void;
  onNote: (item: ScanItem, note: string) => void;
}

/** Everything the user marked known or ignored, with its note: the one place to take a mark back. */
export function ScanMarked({ items, busy, onUnmark, onNote }: ScanMarkedProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<ScanItem | null>(null);
  if (items.length === 0) return <p className={styles.note}>{t('wingman.scan.marked.empty')}</p>;
  return (
    <>
      <ul className={styles.list}>
        {items.map(item => (
          <li key={item.key} className={styles.row} aria-label={item.name}>
            <div className={styles.rowHead}>
              <span className={styles.rowToggleStatic}>
                <span className={styles.rowName}>{item.name}</span>
                {item.publisher && <span className={styles.rowPublisher}>{item.publisher}</span>}
              </span>
              <div className={styles.badges}>{item.mark && <Badge label={t(`wingman.scan.mark.${item.mark.mark}`)} />}</div>
            </div>
            {item.mark?.note ? <p className={styles.what}>{item.mark.note}</p> : <p className={styles.note}>{t('wingman.scan.marked.noNote')}</p>}
            <div className={styles.actions}>
              <Button size="sm" icon={<Pencil size={14} />} disabled={busy} onClick={() => setEditing(item)}>{t('wingman.scan.action.editNote')}</Button>
              <Button size="sm" icon={<Undo2 size={14} />} disabled={busy} onClick={() => onUnmark(item)}>{t('wingman.scan.action.unmark')}</Button>
            </div>
          </li>
        ))}
      </ul>
      {editing && (
        <PromptModal
          open
          title={t('wingman.scan.note.title', { name: editing.name })}
          placeholder={t('wingman.scan.note.placeholder')}
          initialValue={editing.mark?.note ?? ''}
          maxLength={NOTE_MAX}
          allowEmpty
          confirmLabel={t('wingman.scan.note.save')}
          onConfirm={value => { onNote(editing, value.trim()); setEditing(null); }}
          onCancel={() => setEditing(null)}
        />
      )}
    </>
  );
}
