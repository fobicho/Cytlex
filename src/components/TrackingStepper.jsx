import { Minus, Plus } from 'lucide-react';
import { Button } from './ui/button.jsx';
import { useI18n } from '../lib/i18n.js';

export function TrackingStepper({ value, onChange, min = 0, max, step = 1, placeholder = '—', disabled = false }) {
  const { t } = useI18n();
  const current = value === '' || value == null ? null : Number(value);
  const atMin = current == null || current <= min;
  const atMax = current != null && max != null && current >= max;

  const bump = (direction) => {
    const base = current == null ? min : current;
    const next = current == null && direction > 0 ? (min === 0 ? step : min) : base + direction * step;
    onChange(String(Number(Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min, next)).toFixed(2))));
  };

  return (
    <div className="mt-1 flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-1">
      <Button type="button" variant="ghost" size="icon" className="h-6 w-6 shrink-0 rounded-md" aria-label={t('Reducir')} disabled={disabled || atMin} onClick={() => bump(-1)}>
        <Minus className="h-3.5 w-3.5" />
      </Button>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          if (value === '' || value == null) return;
          const numeric = Number(value);
          const upper = max ?? Number.MAX_SAFE_INTEGER;
          const bounded = Number.isFinite(numeric) ? Math.min(upper, Math.max(min, numeric)) : min;
          const stepped = min + Math.round((bounded - min) / step) * step;
          const precision = Math.max(0, String(step).split('.')[1]?.length || 0);
          const normalized = String(Number(Math.min(upper, Math.max(min, stepped)).toFixed(precision)));
          if (normalized !== String(value)) onChange(normalized);
        }}
        placeholder={placeholder}
        aria-label={t('Valor')}
        className="tracking-field-input min-w-0 flex-1 bg-transparent text-center text-sm text-foreground outline-none [appearance:textfield] disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <Button type="button" variant="ghost" size="icon" className="h-6 w-6 shrink-0 rounded-md" aria-label={t('Ampliar')} disabled={disabled || atMax} onClick={() => bump(1)}>
        <Plus className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
