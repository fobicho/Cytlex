import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { cn } from '../lib/utils.js';
import { px, useScale } from '../lib/useScale.js';
import { useI18n } from '../lib/i18n.js';

const ToastCtx = createContext(null);

const ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info
};

const TONES = {
  success: 'text-emerald-400',
  error: 'text-destructive',
  info: 'text-muted-foreground'
};

let seq = 0;

export function ToastProvider({ children }) {
  const { t: tr } = useI18n();
  const scale = useScale();
  const [items, setItems] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    setItems((list) => list.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) {
      clearTimeout(t);
      timers.current.delete(id);
    }
  }, []);

  const toast = useCallback(
    ({ title, description, variant = 'info', duration = 4500, action, icon, loading = false, onDismiss }) => {
      const id = ++seq;
      setItems((list) => [...list.slice(-3), { id, title, description, variant, action, icon, loading, onDismiss }]);
      if (duration !== null) timers.current.set(id, setTimeout(() => dismiss(id), duration));
      return id;
    },
    [dismiss]
  );

  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed z-[100] flex flex-col w-[var(--toast-width)] md:w-[var(--toast-width-desktop)]"
        style={{ top: `calc(${px(48, scale, 40)} + env(safe-area-inset-top, 0px))`, right: `calc(${px(16, scale, 12)} + env(safe-area-inset-right, 0px))`, gap: px(8, scale, 6), '--toast-width': px(300, scale, 240), '--toast-width-desktop': px(360, scale, 288), maxWidth: `calc(100vw - ${px(32, scale, 24)} - env(safe-area-inset-right, 0px))` }}
      >
        <AnimatePresence initial={false}>
          {items.map((item) => {
            const Icon = item.icon || ICONS[item.variant] || Info;
            return (
              <motion.div
                key={item.id}
                layout
                initial={{ opacity: 0, x: 40, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 40, scale: 0.96 }}
                transition={{ duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }}
                className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-card/95 backdrop-blur-xl shadow-2xl px-4 py-3"
              >
                <Icon className={cn('w-4 h-4 mt-0.5 shrink-0', TONES[item.variant] || TONES.info, item.loading && 'animate-spin text-primary')} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium leading-snug">{tr(item.title)}</div>
                  {item.description && (
                    <div className="text-xs text-muted-foreground mt-0.5 leading-snug max-h-40 overflow-y-auto pr-1">
                      {Array.isArray(item.description)
                        ? item.description.map((line, index) => <div key={`${index}-${line}`} className="max-md:line-clamp-2">{tr(line)}</div>)
                        : <div className="whitespace-pre-line">{tr(item.description)}</div>}
                    </div>
                  )}
                  {item.action && (
                    <button
                      type="button"
                      onClick={() => {
                        dismiss(item.id);
                        item.action.onClick?.();
                      }}
                      className="mt-2 text-xs font-medium text-primary hover:underline"
                    >
                      {tr(item.action.label)}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    item.onDismiss?.();
                    dismiss(item.id);
                  }}
                  aria-label={tr('Cerrar')}
                  className="shrink-0 grid place-items-center w-5 h-5 rounded-md text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast fuera de ToastProvider');
  return ctx;
}
