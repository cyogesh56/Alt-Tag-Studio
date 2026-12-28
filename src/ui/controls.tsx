// Small controls shared by every screen. Behaviour comes from Base UI, looks are ours.
import React from 'react';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { Switch as BaseSwitch } from '@base-ui/react/switch';
import { Select as BaseSelect } from '@base-ui/react/select';
import { Check, ChevronDown, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { ariaKeys, keyParts } from '../lib/platform';

export const Kbd: React.FC<{ keys: string; className?: string }> = ({ keys, className }) => (
  <span aria-hidden="true" className={cn('inline-flex gap-1 text-xs', className)}>
    {keyParts(keys).map((k, i) => (
      <kbd key={i} className="font-sans">{k}</kbd>
    ))}
  </span>
);

interface TipProps {
  label: React.ReactNode;
  keys?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  children: React.ReactElement;
}
export const Tip: React.FC<TipProps> = ({ label, keys, side = 'bottom', children }) => (
  <BaseTooltip.Root>
    <BaseTooltip.Trigger render={children} />
    <BaseTooltip.Portal>
      <BaseTooltip.Positioner side={side} sideOffset={8} className="z-50">
        <BaseTooltip.Popup className="pop flex items-center gap-2 rounded-lg bg-ink px-2 py-1 text-xs text-surface max-w-72">
          {label}
          {keys && <Kbd keys={keys} className="opacity-80" />}
        </BaseTooltip.Popup>
      </BaseTooltip.Positioner>
    </BaseTooltip.Portal>
  </BaseTooltip.Root>
);
export const TipProvider = BaseTooltip.Provider;

const VARIANT = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover',
  secondary: 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--line-control)] hover:bg-[color-mix(in_srgb,var(--ink)_6%,var(--surface))]',
  soft: 'bg-accent-soft text-accent-ink hover:bg-[color-mix(in_srgb,var(--accent)_10%,var(--accent-soft))]',
  ghost: 'text-ink hover:bg-hover active:bg-pressed',
  danger: 'bg-danger-soft text-danger hover:bg-[color-mix(in_srgb,var(--danger)_12%,var(--danger-soft))]',
};
const SIZE = { sm: 'h-8 px-3 text-sm', md: 'h-10 px-4 text-sm', lg: 'h-12 px-6 text-base' };

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  busy?: boolean;
  keys?: string;
  ref?: React.Ref<HTMLButtonElement>;
}
export const Button: React.FC<ButtonProps> = ({ variant = 'secondary', size = 'sm', busy, keys, className, children, disabled, ...rest }) => (
  <button
    type="button"
    disabled={disabled}
    aria-busy={busy || undefined}
    aria-keyshortcuts={keys ? ariaKeys(keys) : undefined}
    className={cn(
      'inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,scale,opacity] duration-150 active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none',
      VARIANT[variant], SIZE[size], className,
    )}
    {...rest}
  >
    {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
    {children}
  </button>
);

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  keys?: string;
  side?: TipProps['side'];
  active?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}
/** Icon-only button. The label is both the tooltip and the accessible name. */
export const IconButton: React.FC<IconButtonProps> = ({ label, keys, side, active, className, children, ...rest }) => (
  <Tip label={label} keys={keys} side={side}>
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts={keys ? ariaKeys(keys) : undefined}
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition-[background-color,color,scale] duration-150 hover:bg-hover hover:text-ink active:scale-90 disabled:opacity-40 disabled:pointer-events-none',
        active && 'bg-hover text-ink', className,
      )}
      {...rest}
    >
      {children}
    </button>
  </Tip>
);

export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; labelledBy: string; describedBy?: string }> = ({ checked, onChange, disabled, labelledBy, describedBy }) => (
  <BaseSwitch.Root
    checked={checked}
    onCheckedChange={onChange}
    disabled={disabled}
    aria-labelledby={labelledBy}
    aria-describedby={describedBy}
    className="relative flex h-6 w-10 shrink-0 items-center rounded-full bg-control transition-colors duration-200 data-[checked]:bg-accent data-[disabled]:opacity-45"
  >
    <BaseSwitch.Thumb className="block size-4 translate-x-1 rounded-full bg-white transition-transform duration-200 ease-out data-[checked]:translate-x-5" />
  </BaseSwitch.Root>
);

export interface Option {
  value: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
}
interface SelectProps {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  label: string;
  className?: string;
  quiet?: boolean;
  id?: string;
}
export const Select: React.FC<SelectProps> = ({ value, onChange, options, label, className, quiet, id }) => {
  const current = options.find((o) => o.value === value);
  return (
    <BaseSelect.Root value={value} onValueChange={(v) => v && onChange(v as string)} items={options}>
      <BaseSelect.Trigger
        id={id}
        aria-label={`${label}: ${current?.label ?? 'none'}`}
        className={cn(
          'inline-flex h-8 items-center gap-2 rounded-lg px-2 text-sm transition-colors duration-150 hover:bg-hover data-[popup-open]:bg-hover',
          !quiet && 'h-10 px-3 bg-surface shadow-[inset_0_0_0_1px_var(--line-control)]', className,
        )}
      >
        {current?.icon}
        <span className="truncate">{current?.label}</span>
        <ChevronDown size={16} className="ml-auto text-muted" aria-hidden="true" />
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-50">
          <BaseSelect.Popup className="pop min-w-[var(--anchor-width)] max-w-80 max-h-[var(--available-height)] overflow-y-auto rounded-xl bg-raised p-1 shadow-pop outline-none">
            {options.map((o) => (
              <BaseSelect.Item key={o.value} value={o.value} className="flex min-h-8 cursor-default items-center gap-2 rounded-lg px-2 py-1 text-sm outline-none data-[highlighted]:bg-hover">
                {o.icon}
                <span className="flex min-w-0 flex-col">
                  <BaseSelect.ItemText>{o.label}</BaseSelect.ItemText>
                  {o.hint && <span className="text-xs text-muted">{o.hint}</span>}
                </span>
                <BaseSelect.ItemIndicator className="ml-auto pl-4 text-accent-ink"><Check size={16} aria-hidden="true" /></BaseSelect.ItemIndicator>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
};

/** A row of mutually exclusive choices (radio group). */
export function Segmented<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: React.ReactNode }[]; label: string; className?: string }) {
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step || e.altKey) return;
    e.preventDefault();
    const i = (options.findIndex((o) => o.value === value) + step + options.length) % options.length;
    onChange(options[i].value);
    (e.currentTarget.children[i] as HTMLElement).focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKey} className={cn('inline-flex gap-1 rounded-lg bg-sunken p-1', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-selected-mark={on || undefined}
            onClick={() => onChange(o.value)}
            className={cn('inline-flex h-6 items-center justify-center gap-2 rounded px-2 text-xs font-medium transition-[background-color,color,box-shadow] duration-200', on ? 'bg-raised text-ink shadow-[0_0_0_1px_var(--line)]' : 'text-muted hover:text-ink')}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const Field: React.FC<{ label: string; hint?: React.ReactNode; htmlFor?: string; children: React.ReactNode }> = ({ label, hint, htmlFor, children }) => (
  <div className="flex flex-col gap-2">
    <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
    {children}
    {hint && <p className="text-xs text-muted">{hint}</p>}
  </div>
);

export const inputClass =
  'w-full rounded-lg bg-surface px-3 text-sm shadow-[inset_0_0_0_1px_var(--line-control)] outline-none transition-shadow duration-150 focus:shadow-[inset_0_0_0_2px_var(--accent-ink)]';
