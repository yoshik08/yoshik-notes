'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CopyIcon,
  DotsThreeIcon,
  EraserIcon,
  FileIcon,
  PlusIcon,
  SquaresFourIcon,
  TrashIcon,
  XIcon,
} from '@phosphor-icons/react';
import type { Engine, EngineState } from '@/lib/canvas/engine';
import { PAGE_TEMPLATES, pageSizeOf, type PageTemplate } from '@/lib/canvas/pages';
import { ImageCache, renderNotebookPage, type NotebookPaper } from '@/lib/canvas/scene';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const THUMB_W = 148;

/**
 * Delete a page, with an undo in the toast (page deletes are rare and big). The toast's Undo
 * reverts that delete only: once something newer has been done, it says so instead of undoing that.
 */
export function deletePageWithUndo(engine: Engine, i: number) {
  const nb = engine.notebook;
  if (!nb) return;
  if (nb.pages.length === 1) {
    if (!engine.clearPage(0)) return; // nothing on it: nothing to undo either
    undoToast(engine, 'Page cleared');
    return;
  }
  engine.deletePage(i);
  undoToast(engine, `Page ${i + 1} deleted`);
}

function undoToast(engine: Engine, message: string) {
  const edit = engine.lastEdit;
  toast(message, {
    action: { label: 'Undo', onClick: () => void (engine.undoEdit(edit) || toast('Newer edits came after it: undo those first')) },
    duration: 6000,
  });
}

/** Everything you can do to one page; the same items in the panel and the note menu. */
export function PageMenuItems({ engine, paper, index, onGo }: { engine: Engine; paper: NotebookPaper; index: number; onGo?: () => void }) {
  const count = paper.pages.length;
  const template = paper.pages[index]?.template ?? 'blank';
  return (
    <>
      <DropdownMenuGroup>
        {onGo ? (
          <DropdownMenuItem onSelect={onGo}>
            <FileIcon />
            Go to page
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => engine.insertPage(index)}>
          <PlusIcon />
          New page before
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            const i = engine.insertPage(index + 1);
            if (i >= 0) engine.goToPage(i);
          }}
        >
          <PlusIcon />
          New page after
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            engine.duplicatePage(index);
            engine.goToPage(index + 1);
          }}
        >
          <CopyIcon />
          Duplicate page
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <SquaresFourIcon />
            Template
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            <DropdownMenuRadioGroup value={template} onValueChange={(v) => engine.setPageTemplate(index, v as PageTemplate)}>
              {PAGE_TEMPLATES.map((t) => (
                <DropdownMenuRadioItem key={t.value} value={t.value}>
                  {t.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem disabled={index === 0} onSelect={() => engine.movePage(index, index - 1)}>
          <ArrowUpIcon />
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={index >= count - 1} onSelect={() => engine.movePage(index, index + 1)}>
          <ArrowDownIcon />
          Move down
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => engine.clearPage(index)}>
          <EraserIcon />
          Clear page
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => deletePageWithUndo(engine, index)}>
        <TrashIcon />
        {count === 1 ? 'Clear the only page' : 'Delete page'}
      </DropdownMenuItem>
    </>
  );
}

/** A live preview of one page, redrawn (debounced) when the page changes and only while on screen. */
function PageThumb({ engine, paper, index, rev, images, root }: { engine: Engine; paper: NotebookPaper; index: number; rev: number; images: ImageCache; root: HTMLElement | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const size = pageSizeOf(paper.pageSize);
  const height = Math.round((THUMB_W * size.height) / size.width);
  const page = paper.pages[index];

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => setVisible(entries.some((e) => e.isIntersecting)), { root, rootMargin: '300px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (!visible || !page) return;
    let alive = true;
    const t = setTimeout(async () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const src = await renderNotebookPage(engine.elements, paper, index, (THUMB_W * dpr) / size.width, images);
      const c = ref.current;
      if (!alive || !c) return;
      c.width = src.width;
      c.height = src.height;
      c.getContext('2d')?.drawImage(src, 0, 0);
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // rev covers ink changes; the page's id and template cover moves and template changes.
  }, [engine, paper, index, rev, visible, images, size.width, page]);

  return (
    <canvas
      ref={ref}
      width={THUMB_W}
      height={height}
      aria-hidden="true"
      className={cn('block w-full rounded-[2px]', paper.background === '#000000' ? 'bg-black ring-1 ring-white/16' : 'bg-white')}
      style={{ aspectRatio: `${size.width} / ${size.height}` }}
    />
  );
}

export function PagesPanel({ engine, state, paper, open, onClose }: { engine: Engine; state: EngineState; paper: NotebookPaper; open: boolean; onClose: () => void }) {
  const listRef = useRef<HTMLOListElement>(null);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [images] = useState(() => new ImageCache());
  const count = paper.pages.length;
  const current = state.page;

  // Keep the current page in view inside the list.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-page-index="${current}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, current]);

  const go = (i: number) => {
    engine.goToPage(i);
    if (window.innerWidth < 640) onClose();
  };

  return (
    <aside
      aria-label="Pages"
      aria-hidden={!open}
      inert={!open}
      className={cn(
        // Phones: full height over the dock. Larger screens: stops above the ink tray and dock.
        'material-dock absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-30 flex sm:bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+128px)] w-[196px] flex-col overflow-hidden rounded-[22px] transition-[transform,opacity] duration-300 ease-[var(--ease-drawer)] sm:left-4',
        open ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-[calc(100%+24px)] opacity-0',
      )}
      style={{ top: 'calc(max(0.75rem, env(safe-area-inset-top)) + 60px)' }}
    >
      <div className="flex items-center justify-between gap-2 py-2 pl-4 pr-1.5">
        <p className="type-title text-[15px] text-white">
          Pages <span className="type-edge ml-1 text-[11.5px]">{count}</span>
        </p>
        <button type="button" aria-label="Close pages" onClick={onClose} className="pressable grid size-9 place-items-center rounded-full text-white/75 hover:bg-white/10 hover:text-white">
          <XIcon className="size-4" weight="bold" />
        </button>
      </div>
      <ol
        ref={(el) => {
          listRef.current = el;
          if (el !== root) setRoot(el);
        }}
        className="flex-1 overflow-y-auto overscroll-contain px-4 pb-3 [scrollbar-width:thin]"
        style={{ touchAction: 'pan-y' }}
      >
        {open
          ? paper.pages.map((p, i) => (
              <li key={p.id} data-page-index={i} className="group/page relative pt-2 pb-3">
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-label={`Page ${i + 1}`}
                  aria-current={i === current ? 'page' : undefined}
                  className={cn('pressable block w-full rounded-[3px] outline-offset-2 transition-shadow duration-200', i === current ? 'shadow-[0_0_0_2px_#000,0_0_0_4px_var(--grease)]' : '')}
                >
                  <PageThumb engine={engine} paper={paper} index={i} rev={state.rev} images={images} root={root} />
                </button>
                <div className="mt-1.5 flex items-center justify-between">
                  <span className={cn('type-edge text-[11.5px] tabular-nums', i === current && 'text-white')}>{i + 1}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger aria-label={`Actions for page ${i + 1}`} className="pressable -mr-2 grid size-8 place-items-center rounded-full text-white/65 hover:bg-white/10 hover:text-white data-[state=open]:bg-white/10">
                      <DotsThreeIcon weight="bold" className="size-4.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="right" align="start" className="w-56">
                      <PageMenuItems engine={engine} paper={paper} index={i} onGo={() => go(i)} />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            ))
          : null}
      </ol>
      <div className="border-t border-white/10 p-2">
        <button
          type="button"
          onClick={() => {
            const i = engine.insertPage(count);
            if (i >= 0) engine.goToPage(i);
          }}
          className="pressable flex h-10 w-full items-center justify-center gap-2 rounded-full text-[14px] font-medium text-white hover:bg-white/10"
        >
          <PlusIcon weight="bold" className="size-4" />
          Add page
        </button>
      </div>
    </aside>
  );
}

/** Where you are in the notebook, with previous/next. */
export function PagePill({ engine, page, count, onOpenPages }: { engine: Engine; page: number; count: number; onOpenPages: () => void }) {
  return (
    <div className="material-dock flex items-center rounded-full p-1" role="group" aria-label="Page">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Previous page" disabled={page <= 0} onClick={() => engine.goToPage(page - 1)} className="pressable grid size-9 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white disabled:text-white/25 disabled:hover:bg-transparent">
            <CaretLeftIcon className="size-4" weight="bold" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">Previous page</TooltipContent>
      </Tooltip>
      <button type="button" onClick={onOpenPages} aria-label={`Page ${page + 1} of ${count}. Show pages`} className="pressable tabular h-9 min-w-[4.25rem] rounded-full px-2 text-[13px] font-medium text-white/85 hover:bg-white/10">
        {page + 1} <span className="text-white/45">/ {count}</span>
      </button>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={page >= count - 1 ? 'Add a page' : 'Next page'}
            onClick={() => {
              if (page >= count - 1) {
                const i = engine.insertPage(count);
                if (i >= 0) engine.goToPage(i);
              } else engine.goToPage(page + 1);
            }}
            className="pressable grid size-9 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
          >
            {page >= count - 1 ? <PlusIcon className="size-4" weight="bold" /> : <CaretRightIcon className="size-4" weight="bold" />}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">{page >= count - 1 ? 'Add a page' : 'Next page'}</TooltipContent>
      </Tooltip>
    </div>
  );
}
