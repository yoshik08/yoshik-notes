'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpenTextIcon, InfinityIcon } from '@phosphor-icons/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PAGE_SIZES, PAGE_TEMPLATES, drawTemplate, pageSizeOf, type PageSize, type PageTemplate } from '@/lib/canvas/pages';
import { cn } from '@/lib/utils';

export type NewNoteChoice = { kind: 'canvas' } | { kind: 'notebook'; template: PageTemplate; pageSize: PageSize; background: '#ffffff' | '#000000' };

const PREF_KEY = 'notes:new-note';

/** The last choice, so "New" makes the same kind of note again. */
export function readNewNotePref(): NewNoteChoice {
  const fallback: NewNoteChoice = { kind: 'notebook', template: 'ruled', pageSize: 'a4', background: '#ffffff' };
  try {
    const v = JSON.parse(localStorage.getItem(PREF_KEY) ?? 'null') as Partial<NewNoteChoice> | null;
    if (!v) return fallback;
    if (v.kind === 'canvas') return { kind: 'canvas' };
    const n = v as Partial<Extract<NewNoteChoice, { kind: 'notebook' }>>;
    return {
      kind: 'notebook',
      template: PAGE_TEMPLATES.some((t) => t.value === n.template) ? n.template! : 'ruled',
      pageSize: n.pageSize === 'letter' ? 'letter' : 'a4',
      background: n.background === '#000000' ? '#000000' : '#ffffff',
    };
  } catch {
    return fallback;
  }
}

function savePref(c: NewNoteChoice) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(c));
  } catch {
    /* fine */
  }
}

/** The body for POST /api/notes. */
export function createBody(c: NewNoteChoice) {
  return c.kind === 'notebook' ? { title: 'Untitled', notebook: { template: c.template, pageSize: c.pageSize, background: c.background } } : { title: 'Untitled' };
}

/** A real page of the template, drawn by the same code as the notebook. */
function TemplatePreview({ template, dark, size }: { template: PageTemplate; dark: boolean; size: PageSize }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const s = pageSizeOf(size);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 88;
    const scale = (w * dpr) / s.width;
    c.width = Math.round(w * dpr);
    c.height = Math.round((w * dpr * s.height) / s.width);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = dark ? '#000' : '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    // Thicker lines than true scale, or they vanish at this size.
    drawTemplate(ctx, { x: 0, y: 0, width: s.width, height: s.height }, template, dark, 1.6 / scale);
  }, [template, dark, s.width, s.height]);
  return <canvas ref={ref} aria-hidden="true" className={cn('block w-full rounded-[2px]', dark && 'ring-1 ring-white/16')} style={{ aspectRatio: `${s.width} / ${s.height}` }} />;
}

function Segment<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-white/[0.07] p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('pressable h-8 flex-1 rounded-full px-3 text-[13px] text-white/70', value === o.value && 'bg-white/[0.17] text-white')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function NewNoteDialog({ open, onOpenChange, onCreate, busy }: { open: boolean; onOpenChange: (o: boolean) => void; onCreate: (c: NewNoteChoice) => void; busy: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-[22px] bg-[#111] p-0 sm:max-w-[560px]">
        {/* Mounted per opening, so it starts from the last choice. */}
        <NewNoteForm onCancel={() => onOpenChange(false)} onCreate={onCreate} busy={busy} />
      </DialogContent>
    </Dialog>
  );
}

function NewNoteForm({ onCancel, onCreate, busy }: { onCancel: () => void; onCreate: (c: NewNoteChoice) => void; busy: boolean }) {
  const [initial] = useState(readNewNotePref);
  const [kind, setKind] = useState<'canvas' | 'notebook'>(initial.kind);
  const [template, setTemplate] = useState<PageTemplate>(initial.kind === 'notebook' ? initial.template : 'ruled');
  const [pageSize, setPageSize] = useState<PageSize>(initial.kind === 'notebook' ? initial.pageSize : 'a4');
  const [background, setBackground] = useState<'#ffffff' | '#000000'>(initial.kind === 'notebook' ? initial.background : '#ffffff');

  const create = () => {
    const c: NewNoteChoice = kind === 'canvas' ? { kind } : { kind, template, pageSize, background };
    savePref(c);
    onCreate(c);
  };

  return (
    <>
      <div className="px-6 pt-6">
        <DialogTitle className="type-title text-[21px] text-white">New</DialogTitle>
        <DialogDescription className="mt-1 text-[14px] text-text-2">A notebook has pages, like paper. A whiteboard never runs out.</DialogDescription>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2 px-6" role="radiogroup" aria-label="Kind of note">
        {(
          [
            { value: 'notebook', label: 'Notebook', hint: 'Pages for lectures and study', icon: BookOpenTextIcon },
            { value: 'canvas', label: 'Whiteboard', hint: 'One endless page', icon: InfinityIcon },
          ] as const
        ).map((k) => (
          <button
            key={k.value}
            type="button"
            role="radio"
            aria-checked={kind === k.value}
            onClick={() => setKind(k.value)}
            className={cn(
              'pressable flex items-center gap-3 rounded-[14px] p-3 text-left ring-1 ring-white/10 transition-colors',
              kind === k.value ? 'bg-white/[0.12] ring-white/30' : 'hover:bg-white/[0.05]',
            )}
          >
            <k.icon className="size-6 shrink-0 text-white" weight={kind === k.value ? 'fill' : 'regular'} />
            <span className="min-w-0">
              <span className="block text-[14.5px] font-semibold text-white">{k.label}</span>
              <span className="block truncate text-[12.5px] text-text-2">{k.hint}</span>
            </span>
          </button>
        ))}
      </div>

      {kind === 'notebook' ? (
        <div className="mt-5 px-6">
          <p className="type-edge mb-2 text-[11.5px]">Paper</p>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6" role="radiogroup" aria-label="Page template">
            {PAGE_TEMPLATES.map((t) => (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={template === t.value}
                aria-label={t.label}
                onClick={() => setTemplate(t.value)}
                className="pressable group flex flex-col items-center gap-1.5 rounded-[6px] outline-offset-2"
              >
                <span className={cn('block w-full rounded-[3px] transition-shadow duration-150', template === t.value ? 'shadow-[0_0_0_2px_#111,0_0_0_4px_var(--grease)]' : '')}>
                  <TemplatePreview template={t.value} dark={background === '#000000'} size={pageSize} />
                </span>
                <span className={cn('text-[12px] leading-tight', template === t.value ? 'text-white' : 'text-text-2')}>{t.label}</span>
              </button>
            ))}
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Segment
              label="Paper colour"
              value={background}
              onChange={setBackground}
              options={[
                { value: '#ffffff', label: 'White' },
                { value: '#000000', label: 'Black' },
              ]}
            />
            <Segment label="Page size" value={pageSize} onChange={setPageSize} options={(Object.keys(PAGE_SIZES) as PageSize[]).map((k) => ({ value: k, label: PAGE_SIZES[k].label }))} />
          </div>
        </div>
      ) : null}

      <div className="mt-6 flex justify-end gap-2 border-t border-white/10 px-6 py-4">
        <button type="button" onClick={onCancel} className="pressable h-10 rounded-full px-4 text-[14px] text-white/85 hover:bg-white/10">
          Cancel
        </button>
        <button type="button" disabled={busy} onClick={create} className="pressable h-10 rounded-full bg-white px-5 text-[14px] font-semibold text-black hover:bg-white/90 disabled:opacity-60">
          {busy ? 'Creating…' : kind === 'notebook' ? 'Create notebook' : 'Create whiteboard'}
        </button>
      </div>
    </>
  );
}
