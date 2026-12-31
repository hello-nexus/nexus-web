import { useEffect, useRef, useState } from 'react';
import { InfoTooltip } from '../../../../components/common/InfoTooltip/InfoTooltip';
import { Select, type SelectOption } from '../../../../components/common/Select/Select';
import { useTranslation } from '../../../../lib/i18n';
import { setLightingMaxRate } from '../../../../api/lighting';
import styles from './LedMapEditor.module.scss';

export const RATE_CAP_OPTIONS_HZ = [30, 25, 20, 15, 10, 5, 1] as const;
// Devices with a rate ceiling (keyboards that miss keys while lighting streams) get their own set, cut at the ceiling.
const CEILING_OPTIONS_HZ = [30, 15, 10, 5, 3, 2, 1] as const;
const MEK4_OPTIONS_HZ = [30, 20, 15, 10, 5, 3, 2, 1] as const;
const OFF = '';

/** The preset caps, plus the card's own value when a device reports one outside them, sorted into place. */
function rateCapChoices(id: string, current: number | null, ceilingHz: number | null): number[] {
  const presets: number[] = ceilingHz == null
    ? [...RATE_CAP_OPTIONS_HZ]
    : id.startsWith('ibp:mek4-keyboard:') ? [...MEK4_OPTIONS_HZ] : [...CEILING_OPTIONS_HZ];
  const hzs = presets.filter(hz => ceilingHz == null || hz <= ceilingHz).sort((a, b) => b - a);
  if (current != null && current >= 1 && !hzs.includes(current)) {
    hzs.push(current);
    hzs.sort((a, b) => b - a);
  }
  return hzs;
}

interface Props {
  id: string;
  /** The effective cap in Hz; null = Off. */
  value: number | null;
  /** The cap the device runs at until the user picks one. When set, it replaces Off: clearing the choice returns to it. */
  defaultHz?: number | null;
  /** The fastest cap the device accepts; faster ones are not offered. */
  ceilingHz?: number | null;
  onFail: () => void;
  /** Called once each time the save queue drains after a success, so the parent refetches the device list; also after a request with an unknown outcome. */
  onSaved?: () => void;
}

/** Per-device frame-rate cap. Applies on change; reverts when the save fails. Mount one per card (key by id). */
export function RateCapSelect({ id, value, defaultHz = null, ceilingHz = null, onFail, onSaved }: Props) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<number | null>(value);
  // Only the newest request reverts the display, to the last confirmed value. An older
  // success records the confirmed value only if it is newer than the last confirmation.
  const seq = useRef(0);
  // Requests in flight. While any is, a value arriving from the parent (an older
  // save's refetch) must not overwrite a newer pick.
  const pending = useRef(new Set<number>());
  const confirmed = useRef<number | null>(value);
  const confirmedSeq = useRef(0);
  const shown = useRef(value);
  const saved = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (pending.current.size > 0) return;
    confirmed.current = value;
    shown.current = value;
    setCurrent(value);
  }, [value]);

  // A cap equal to the default is the default itself, so it is shown as that one entry, not twice.
  const options: SelectOption[] = [
    {
      value: OFF,
      label: defaultHz == null
        ? t('lighting.ledMap.rateCapOff')
        : t('lighting.ledMap.rateCapDefault', { hz: defaultHz }),
    },
    ...rateCapChoices(id, current, ceilingHz).filter(hz => hz !== defaultHz).map(hz => ({
      value: String(hz), label: t('lighting.ledMap.rateCapHz', { hz }),
    })),
  ];

  const handleChange = (v: string) => {
    const next = v === OFF ? null : Number(v);
    const mine = ++seq.current;
    pending.current.add(mine);
    shown.current = next;
    setCurrent(next);
    const settle = () => {
      pending.current.delete(mine);
      if (pending.current.size > 0) return;
      if (mounted.current && shown.current !== confirmed.current) {
        shown.current = confirmed.current;
        setCurrent(confirmed.current);
      }
      if (saved.current) {
        saved.current = false;
        onSaved?.();
      }
    };
    const fail = () => {
      if (mine !== seq.current || !mounted.current) return;
      shown.current = confirmed.current;
      setCurrent(confirmed.current);
      onFail();
    };
    setLightingMaxRate(id, next)
      .then(r => {
        if (!r) {
          saved.current = true;
          fail();
        } else if (r.error) fail();
        else {
          saved.current = true;
          if (mine > confirmedSeq.current) {
            confirmed.current = next;
            confirmedSeq.current = mine;
          }
        }
        settle();
      })
      .catch(() => {
        saved.current = true;
        fail();
        settle();
      });
  };

  return (
    <div className={styles.rateCapField}>
      <span>{t('lighting.ledMap.rateCap')}</span>
      <InfoTooltip message={t('lighting.ledMap.rateCapHint')} side="top" />
      <Select
        value={current == null || current === defaultHz ? OFF : String(current)}
        onChange={handleChange}
        options={options}
        ariaLabel={t('lighting.ledMap.rateCap')}
      />
    </div>
  );
}
