// Notebooks: a note made of real pages (A4 or Letter) stacked top to bottom,
// each with its own paper template, the way a paper notebook works.
//
// Storage keeps every mark's position relative to its own page (the element's
// `page` field names the page id, and y is measured from that page's top).
// Pages are laid out in the world one under another, so inserting, deleting or
// reordering pages only changes the page list; ink is never rewritten.
//
// This module is shared by the server (validation) and the client (layout and
// drawing): no DOM here beyond a 2D context passed in.

export type PageTemplate = 'blank' | 'ruled' | 'narrow' | 'grid' | 'dots' | 'cornell';
export type PageSize = 'a4' | 'letter';

export interface PageDef {
  id: string;
  template: PageTemplate;
}

export const PAGE_TEMPLATES: ReadonlyArray<{ value: PageTemplate; label: string }> = [
  { value: 'ruled', label: 'Ruled' },
  { value: 'narrow', label: 'Narrow ruled' },
  { value: 'grid', label: 'Grid' },
  { value: 'dots', label: 'Dots' },
  { value: 'cornell', label: 'Cornell' },
  { value: 'blank', label: 'Blank' },
];
export const TEMPLATE_SET = new Set<string>(PAGE_TEMPLATES.map((t) => t.value));

/** World units are CSS pixels at 96 dpi, so 100% zoom is real paper size on most screens. */
export const PAGE_SIZES: Record<PageSize, { width: number; height: number; label: string; points: [number, number] }> = {
  a4: { width: 794, height: 1123, label: 'A4', points: [595.28, 841.89] },
  letter: { width: 816, height: 1056, label: 'US Letter', points: [612, 792] },
};

/** Space between pages in the world (and on screen at 100%). */
export const PAGE_GAP = 36;
export const MAX_PAGES = 500;

export interface PageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function pageSizeOf(size: PageSize | undefined) {
  return PAGE_SIZES[size === 'letter' ? 'letter' : 'a4'];
}

/** Page i's rectangle in world coordinates: centred on x = 0, page 1 starts at y = 0. */
export function pageRect(i: number, size: PageSize | undefined): PageRect {
  const s = pageSizeOf(size);
  return { x: -s.width / 2, y: i * (s.height + PAGE_GAP), width: s.width, height: s.height };
}

export function pageTop(i: number, size: PageSize | undefined) {
  return i * (pageSizeOf(size).height + PAGE_GAP);
}

/** The page a world y belongs to (the gap below a page counts as that page), clamped to the notebook. */
export function pageIndexAtY(y: number, size: PageSize | undefined, count: number) {
  const s = pageSizeOf(size);
  const i = Math.floor((y + PAGE_GAP / 2) / (s.height + PAGE_GAP));
  return Math.max(0, Math.min(count - 1, i));
}

/** Is the world point on paper (not in a gap or off the sides)? */
export function onPage(x: number, y: number, size: PageSize | undefined, count: number): number {
  const s = pageSizeOf(size);
  if (x < -s.width / 2 || x > s.width / 2 || y < 0) return -1;
  const i = Math.floor(y / (s.height + PAGE_GAP));
  if (i >= count) return -1;
  return y - pageTop(i, size) <= s.height ? i : -1;
}

/** The "add a page" tile drawn under the last page. */
export function addTileRect(count: number, size: PageSize | undefined): PageRect {
  const s = pageSizeOf(size);
  return { x: -s.width / 2, y: count * (s.height + PAGE_GAP), width: s.width, height: 132 };
}

/** The template's ink colours, by paper. */
function tones(dark: boolean) {
  return dark
    ? { line: 'rgba(255,255,255,0.15)', strong: 'rgba(255,255,255,0.26)', dot: 'rgba(255,255,255,0.32)', margin: 'rgba(255,120,110,0.34)' }
    : { line: 'rgba(40,80,140,0.17)', strong: 'rgba(40,80,140,0.3)', dot: 'rgba(0,0,0,0.26)', margin: 'rgba(214,60,50,0.34)' };
}

/** Line pitch, in world units, of each template. */
export const TEMPLATE_PITCH: Record<PageTemplate, number> = { blank: 0, ruled: 32, narrow: 25, grid: 24, dots: 24, cornell: 30 };
const TOP_MARGIN = 104;

/**
 * Draw a page's template inside its rectangle. The context carries the world
 * transform; `px` is the size of one screen pixel in world units, so lines stay
 * hairline-crisp at any zoom.
 */
export function drawTemplate(ctx: CanvasRenderingContext2D, r: PageRect, template: PageTemplate, dark: boolean, px: number) {
  if (template === 'blank') return;
  const t = tones(dark);
  const pitch = TEMPLATE_PITCH[template];
  // When zoomed far out the pattern would turn into grey mush: thin it out.
  const skip = pitch / px < 5 ? Math.ceil(5 / (pitch / px)) : 1;
  const lw = Math.max(px, 0.9);
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.width, r.height);
  ctx.clip();

  if (template === 'dots') {
    ctx.fillStyle = t.dot;
    const d = Math.max(px * 1.2, 1.7);
    const step = pitch * skip;
    const ox = r.x + ((r.width % step) / 2 || step / 2);
    for (let y = r.y + step; y < r.y + r.height - step / 2; y += step) for (let x = ox; x < r.x + r.width; x += step) ctx.fillRect(x - d / 2, y - d / 2, d, d);
  } else if (template === 'grid') {
    const step = pitch * skip;
    ctx.strokeStyle = t.line;
    ctx.lineWidth = lw;
    ctx.beginPath();
    const ox = r.x + (r.width % step) / 2;
    const oy = r.y + (r.height % step) / 2;
    for (let x = ox; x <= r.x + r.width + 0.01; x += step) {
      ctx.moveTo(x, r.y);
      ctx.lineTo(x, r.y + r.height);
    }
    for (let y = oy; y <= r.y + r.height + 0.01; y += step) {
      ctx.moveTo(r.x, y);
      ctx.lineTo(r.x + r.width, y);
    }
    ctx.stroke();
  } else if (template === 'ruled' || template === 'narrow') {
    const step = pitch * skip;
    ctx.strokeStyle = t.line;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let y = r.y + TOP_MARGIN; y < r.y + r.height - pitch * 0.6; y += step) {
      ctx.moveTo(r.x, y);
      ctx.lineTo(r.x + r.width, y);
    }
    ctx.stroke();
    // The margin rule, as printed on school paper.
    ctx.strokeStyle = t.margin;
    ctx.beginPath();
    const mx = r.x + (template === 'narrow' ? 80 : 96);
    ctx.moveTo(mx, r.y);
    ctx.lineTo(mx, r.y + r.height);
    ctx.stroke();
  } else if (template === 'cornell') {
    // Title band, a cue column on the left, notes on the right, summary at the bottom.
    const cue = Math.round(r.width * 0.28);
    const summary = Math.round(r.height * 0.2);
    const top = 96;
    const bottom = r.y + r.height - summary;
    ctx.strokeStyle = t.line;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let y = r.y + top + pitch * skip; y < bottom - 4; y += pitch * skip) {
      ctx.moveTo(r.x + cue, y);
      ctx.lineTo(r.x + r.width, y);
    }
    ctx.stroke();
    ctx.strokeStyle = t.strong;
    ctx.lineWidth = Math.max(px * 1.5, 1.4);
    ctx.beginPath();
    ctx.moveTo(r.x, r.y + top);
    ctx.lineTo(r.x + r.width, r.y + top);
    ctx.moveTo(r.x + cue, r.y + top);
    ctx.lineTo(r.x + cue, bottom);
    ctx.moveTo(r.x, bottom);
    ctx.lineTo(r.x + r.width, bottom);
    ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ notebook settings

export interface NotebookSettings {
  layout: 'pages';
  pageSize: PageSize;
  pages: PageDef[];
}

/** Server and import validation for the notebook part of canvasSettings. Null when valid. */
export function checkNotebook(raw: Record<string, unknown>): string | null {
  if (raw.layout === undefined) {
    return raw.pages === undefined && raw.pageSize === undefined ? null : 'pages need layout "pages"';
  }
  if (raw.layout !== 'pages') return 'unknown layout';
  if (raw.pageSize !== 'a4' && raw.pageSize !== 'letter') return 'unknown page size';
  const pages = raw.pages;
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > MAX_PAGES) return 'invalid page list';
  const ids = new Set<string>();
  for (const p of pages) {
    if (!p || typeof p !== 'object') return 'invalid page';
    const q = p as Record<string, unknown>;
    if (typeof q.id !== 'string' || !q.id || q.id.length > 40 || ids.has(q.id)) return 'invalid page id';
    if (typeof q.template !== 'string' || !TEMPLATE_SET.has(q.template)) return 'unknown page template';
    ids.add(q.id);
  }
  return null;
}

/** Only the known notebook fields, in a fixed shape. */
export function pickNotebook(raw: Record<string, unknown>): NotebookSettings | null {
  if (raw.layout !== 'pages' || checkNotebook(raw)) return null;
  return {
    layout: 'pages',
    pageSize: raw.pageSize as PageSize,
    pages: (raw.pages as PageDef[]).map((p) => ({ id: p.id, template: p.template })),
  };
}
