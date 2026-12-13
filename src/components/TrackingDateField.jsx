import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../lib/i18n.js';
import { cn } from '../lib/utils.js';
import { px, useScale, fontPx } from '../lib/useScale.js';
import { Button } from './ui/button.jsx';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const pad = (value) => String(value).padStart(2, '0');
const toISO = (value) => value ? `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}` : '';
const fromISO = (value) => {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date();
};
const formatDate = (iso) => {
  if (!iso) return '';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
};
const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function TrackingDateField({ value, onChange, disabled = false, align = 'start' }) {
  const { language, t } = useI18n();
  const scale = useScale();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const today = useMemo(() => new Date(), []);
  const [cursor, setCursor] = useState(() => {
    const date = fromISO(value);
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const btnRef = useRef(null);

  const place = () => {
    const button = btnRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const edge = Number.parseInt(px(8, scale, 6), 10);
    const dialogRect = rootRef.current?.closest('[role="dialog"]')?.getBoundingClientRect();
    const minLeft = dialogRect ? dialogRect.left + edge : edge;
    const maxRight = Math.min(dialogRect?.right ? dialogRect.right - edge : window.innerWidth - edge, window.innerWidth - edge);
    const availableWidth = Math.max(1, maxRight - minLeft);
    const width = Math.min(Math.max(rect.width, Number.parseInt(px(224, scale, 184), 10)), availableWidth);
    const height = panelRef.current?.offsetHeight || 300;
    const gap = Number.parseInt(px(4, scale, 3), 10);
    const below = window.innerHeight - rect.bottom;
    const top = below < height + gap * 2 && rect.top > below ? rect.top - height - gap : rect.bottom + gap;
    const preferredLeft = align === 'end' || rect.left + width > maxRight ? rect.right - width : rect.left;
    const left = Math.min(Math.max(minLeft, preferredLeft), maxRight - width);
    setPos({ top, left, width });
  };

  useLayoutEffect(() => {
    if (!open) return undefined;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, cursor, align]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (rootRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const date = fromISO(value);
    setCursor(new Date(date.getFullYear(), date.getMonth(), 1));
  }, [open, value]);

  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const startPad = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells = [
    ...Array.from({ length: startPad }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => new Date(cursor.getFullYear(), cursor.getMonth(), index + 1))
  ];
  const shift = (amount) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + amount, 1));

  const panel = (
    <div
      ref={panelRef}
      style={pos ? { top: pos.top, left: pos.left, width: pos.width } : undefined}
      className="fixed z-[70] rounded-lg border border-border bg-card p-3 shadow-2xl"
      data-scrollable
    >
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => shift(-1)} aria-label={t('Mes anterior')} className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-sm font-medium">
          {new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es', { month: 'long' }).format(cursor)} {cursor.getFullYear()}
        </span>
        <button type="button" onClick={() => shift(1)} aria-label={t('Mes siguiente')} className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {WEEKDAYS.map((_, index) => (
          <span key={index} className="grid h-7 place-items-center text-muted-foreground" style={{ fontSize: fontPx(11, scale, 9) }}>
            {new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es', { weekday: 'short' }).format(new Date(2024, 0, 1 + index)).slice(0, 1).toLocaleUpperCase(language === 'en' ? 'en-US' : 'es')}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((date, index) => {
          if (!date) return <span key={`empty-${index}`} />;
          const active = sameDay(date, value ? fromISO(value) : null);
          const isToday = sameDay(date, today);
          return (
            <button
              key={date.toISOString()}
              type="button"
              onClick={() => { onChange(toISO(date)); setOpen(false); }}
              className={cn(
                'grid h-8 min-w-0 place-items-center rounded-md text-sm transition-colors',
                active ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent',
                !active && isToday && 'ring-1 ring-border'
              )}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex gap-2 border-t border-border pt-2">
        <Button type="button" variant="ghost" size="sm" className="h-7 flex-1 text-xs" onClick={() => { onChange(toISO(today)); setOpen(false); }}>
          {t('Hoy')}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 flex-1 text-xs" onClick={() => { onChange(''); setOpen(false); }}>
          {t('Borrar')}
        </Button>
      </div>
    </div>
  );

  return (
    <div ref={rootRef} className="relative mt-1">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex h-8 w-full items-center gap-2 rounded-lg border border-border bg-background pl-2.5 pr-2.5 text-sm text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
      >
        <span className={cn('flex-1 truncate text-left', !value && 'text-muted-foreground')}>
          {value ? formatDate(value) : '—'}
        </span>
        <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>

      {open && createPortal(panel, document.body)}
    </div>
  );
}
