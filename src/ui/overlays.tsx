// Dialogs, menus, confirmations and notifications.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button, IconButton, Kbd } from './controls';

// ---- Dialog ----------------------------------------------------------------

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  hideTitle?: boolean;
  className?: string;
  initialFocus?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}
/** Solid modal panel. Traps focus, closes on Escape, returns focus when done. */
export const Sheet: React.FC<SheetProps> = ({ open, onClose, title, hideTitle, className, initialFocus, children }) => {
  // Focusing the Close button would pop its tooltip open, which then takes the first Escape.
  const popupRef = useRef<HTMLDivElement>(null);
  return (
  <BaseDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className="scrim fixed inset-0 z-40" />
      <BaseDialog.Viewport className="fixed inset-0 z-40 flex items-center justify-center p-4 md:p-8">
        <BaseDialog.Popup ref={popupRef} initialFocus={initialFocus ?? popupRef} className={cn('sheet flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-surface shadow-dialog outline-none', className)}>
          {hideTitle ? (
            <BaseDialog.Title className="sr-only">{title}</BaseDialog.Title>
          ) : (
            <header className="flex h-16 shrink-0 items-center justify-between border-b border-line pl-6 pr-4">
              <BaseDialog.Title className="text-lg font-semibold">{title}</BaseDialog.Title>
              <IconButton label="Close" onClick={onClose}><X size={20} aria-hidden="true" /></IconButton>
            </header>
          )}
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  </BaseDialog.Root>
);
};

// ---- Menu ------------------------------------------------------------------

export type MenuEntry =
  | { type?: 'item'; label: string; icon?: React.ReactNode; keys?: string; onSelect: () => void; disabled?: boolean; danger?: boolean; hint?: string }
  | { type: 'separator' }
  | { type: 'radio'; label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void };

const ITEM = 'flex min-h-8 cursor-default items-center gap-2 rounded-lg px-2 py-1 text-sm outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-45';

export const Menu: React.FC<{ trigger: React.ReactElement; items: MenuEntry[]; align?: 'start' | 'end'; side?: 'bottom' | 'right' | 'top' }> = ({ trigger, items, align = 'end', side = 'bottom' }) => (
  <BaseMenu.Root>
    <BaseMenu.Trigger render={trigger} />
    <BaseMenu.Portal>
      <BaseMenu.Positioner sideOffset={4} align={align} side={side} className="z-50">
        <BaseMenu.Popup className="pop min-w-56 max-w-80 rounded-xl bg-raised p-1 shadow-pop outline-none">
          {items.map((it, i) =>
            it.type === 'separator' ? (
              <BaseMenu.Separator key={i} className="mx-2 my-1 h-px bg-line" />
            ) : it.type === 'radio' ? (
              <BaseMenu.Group key={i}>
                <BaseMenu.GroupLabel className="px-2 py-1 text-xs text-muted">{it.label}</BaseMenu.GroupLabel>
                <BaseMenu.RadioGroup value={it.value} onValueChange={(v) => it.onChange(v as string)}>
                  {it.options.map((o) => (
                    <BaseMenu.RadioItem key={o.value} value={o.value} closeOnClick className={ITEM}>
                      <span className="w-4 text-accent-ink"><BaseMenu.RadioItemIndicator><Check size={16} aria-hidden="true" /></BaseMenu.RadioItemIndicator></span>
                      {o.label}
                    </BaseMenu.RadioItem>
                  ))}
                </BaseMenu.RadioGroup>
              </BaseMenu.Group>
            ) : (
              <BaseMenu.Item key={i} disabled={it.disabled} onClick={it.onSelect} className={cn(ITEM, it.danger && 'text-danger')}>
                {it.icon}
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{it.label}</span>
                  {it.hint && <span className="text-xs text-muted">{it.hint}</span>}
                </span>
                {it.keys && <Kbd keys={it.keys} className="ml-auto pl-6 text-muted" />}
              </BaseMenu.Item>
            ),
          )}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  </BaseMenu.Root>
);

// ---- Feedback: toasts and questions ----------------------------------------

export type ToastKind = 'info' | 'success' | 'error';
export interface ToastAction { label: string; run: () => void }
interface ToastItem { id: number; message: string; kind: ToastKind; action?: ToastAction }

interface Question {
  title: string;
  body: string;
  /** Buttons after Cancel, in order. The last one is the main action. */
  choices: { id: string; label: string; danger?: boolean }[];
}

interface Feedback {
  toast: (message: string, kind?: ToastKind, action?: ToastAction) => void;
  /** Resolves to the chosen id, or null if cancelled. */
  ask: (q: Question) => Promise<string | null>;
}
const FeedbackContext = createContext<Feedback>({ toast: () => {}, ask: async () => null });
export const useFeedback = () => useContext(FeedbackContext);

const ToastRow: React.FC<{ item: ToastItem; onDone: (id: number) => void }> = ({ item, onDone }) => {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const t = setTimeout(() => onDone(item.id), item.action || item.kind === 'error' ? 9000 : 4500);
    return () => clearTimeout(t);
  }, [held, item, onDone]);
  const Icon = item.kind === 'error' ? TriangleAlert : item.kind === 'success' ? CheckCircle2 : Info;
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: -16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto flex min-h-12 max-w-lg items-center gap-2 rounded-xl bg-raised py-2 pl-4 pr-2 text-sm shadow-pop"
    >
      <Icon size={20} aria-hidden="true" className={item.kind === 'error' ? 'text-danger' : item.kind === 'success' ? 'text-ok' : 'text-accent-ink'} />
      <span className="py-1 pr-2">{item.message}</span>
      {item.action && (
        <Button variant="ghost" className="text-accent-ink" onClick={() => { item.action!.run(); onDone(item.id); }}>{item.action.label}</Button>
      )}
      <IconButton label="Dismiss" side="bottom" onClick={() => onDone(item.id)}><X size={16} aria-hidden="true" /></IconButton>
    </motion.li>
  );
};

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [question, setQuestion] = useState<Question | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const answerRef = useRef<((v: string | null) => void) | null>(null);
  const nextId = useRef(1);
  const safeRef = useRef<HTMLButtonElement>(null);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback<Feedback['toast']>((message, kind = 'info', action) => {
    const id = nextId.current++;
    // Repeating the same message replaces it instead of stacking.
    setToasts((t) => [...t.filter((x) => x.message !== message), { id, message, kind, action }].slice(-3));
  }, []);
  const ask = useCallback<Feedback['ask']>((q) => {
    answerRef.current?.(null);
    setQuestion(q);
    setIsAsking(true);
    return new Promise((resolve) => { answerRef.current = resolve; });
  }, []);
  const answer = (v: string | null) => {
    answerRef.current?.(v);
    answerRef.current = null;
    setIsAsking(false);
  };
  const value = useMemo(() => ({ toast, ask }), [toast, ask]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <ol aria-live="polite" aria-label="Notifications" className="pointer-events-none fixed inset-x-0 top-2 z-[60] flex flex-col items-center gap-2 px-4">
        <AnimatePresence initial={false}>
          {toasts.map((t) => <ToastRow key={t.id} item={t} onDone={dismiss} />)}
        </AnimatePresence>
      </ol>
      <AlertDialog.Root open={isAsking} onOpenChange={(o) => !o && answer(null)}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="scrim fixed inset-0 z-50" />
          <AlertDialog.Popup initialFocus={safeRef} className="sheet fixed left-1/2 top-1/2 z-50 -ml-[min(200px,calc(50vw-16px))] -mt-24 w-[min(400px,calc(100vw-32px))] rounded-2xl bg-surface p-6 shadow-dialog outline-none">
            <AlertDialog.Title className="text-base font-semibold">{question?.title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted">{question?.body}</AlertDialog.Description>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button ref={safeRef} onClick={() => answer(null)}>Cancel</Button>
              {question?.choices.map((c, i) => (
                <Button key={c.id} variant={c.danger ? 'danger' : i === question.choices.length - 1 ? 'primary' : 'secondary'} onClick={() => answer(c.id)}>{c.label}</Button>
              ))}
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </FeedbackContext.Provider>
  );
};
