import fs from 'node:fs';
import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { signIn, drawStroke, getNote, ORIGIN } from './helpers';

// Notebooks: pages like paper. Every page action must save, undo, survive a
// reload, and never rewrite the ink on other pages.

type Settings = { background: string; layout?: string; pageSize?: string; pages?: Array<{ id: string; template: string }> };
type El = Record<string, unknown> & { id: string; page?: string; y: number };

const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible({ timeout: 8_000 });
const pill = (page: Page) => page.getByRole('button', { name: /^Page \d+ of \d+/ });

async function note(request: APIRequestContext, id: string) {
  const { body } = await getNote(request, id);
  return body as { canvasSettings: Settings; elements: El[] };
}

async function createNotebook(request: APIRequestContext, template = 'ruled') {
  const res = await request.post(`${ORIGIN}/notes/api/notes`, { data: { title: 'Lecture notes', notebook: { template, pageSize: 'a4', background: '#ffffff' } } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

test('make a notebook from the library: template, paper and size are kept', async ({ page, context }) => {
  await signIn(context, { googleId: `nb-create-${Date.now()}` });
  await page.goto('/notes');
  await page.getByRole('button', { name: /new note/i }).first().click();
  await page.getByRole('radio', { name: /notebook/i }).click();
  await page.getByRole('radio', { name: 'Cornell' }).click();
  await page.getByRole('radio', { name: 'Black' }).click();
  await page.getByRole('radio', { name: 'US Letter' }).click();
  await page.getByRole('button', { name: 'Create notebook' }).click();
  await expect(page).toHaveURL(/\/notes\/[0-9a-f]{24}$/);
  const id = page.url().split('/').pop()!;
  await expect(pill(page)).toHaveText(/1\s*\/ 1/);

  const s = (await note(context.request, id)).canvasSettings;
  expect(s.layout).toBe('pages');
  expect(s.pageSize).toBe('letter');
  expect(s.background).toBe('#000000');
  expect(s.pages).toHaveLength(1);
  expect(s.pages![0].template).toBe('cornell');

  // The library remembers the choice and shows the notebook with its page count.
  await page.goto('/notes');
  await expect(page.locator(`[data-frame="${id}"]`)).toContainText('1 page');
  await page.getByRole('button', { name: /new note/i }).first().click();
  await expect(page.getByRole('radio', { name: 'Cornell' })).toHaveAttribute('aria-checked', 'true');
});

test('pages: write, add, move, duplicate, delete with undo, template; ink stays on its page', async ({ page, context }) => {
  await signIn(context, { googleId: `nb-pages-${Date.now()}` });
  const id = await createNotebook(context.request);
  await page.goto(`/notes/${id}`);
  await expect(pill(page)).toHaveText(/1\s*\/ 1/);

  // Ink on page 1 is stored against page 1, measured from its top.
  await drawStroke(page, [400, 300], [700, 340]);
  await saved(page);
  let n = await note(context.request, id);
  const p1 = n.canvasSettings.pages![0].id;
  expect(n.elements).toHaveLength(1);
  expect(n.elements[0].page).toBe(p1);

  // Off the paper (the black around the page) the pen does nothing.
  await drawStroke(page, [40, 300], [100, 340]);
  await page.waitForTimeout(800);
  expect((await note(context.request, id)).elements).toHaveLength(1);

  // "+" on the pill adds page 2 and goes there; ink lands on page 2.
  await page.getByRole('button', { name: 'Add a page' }).click();
  await expect(pill(page)).toHaveText(/2\s*\/ 2/);
  await page.waitForTimeout(700); // the glide
  await drawStroke(page, [400, 300], [700, 300]);
  await saved(page);
  n = await note(context.request, id);
  const p2 = n.canvasSettings.pages![1].id;
  const onP2 = n.elements.find((e) => e.page === p2)!;
  expect(onP2).toBeTruthy();
  expect(onP2.y).toBeGreaterThan(0);
  expect(onP2.y).toBeLessThan(1123);
  const before = JSON.stringify(n.elements);

  // Move page 2 up from the pages panel: only the page order changes, no ink is rewritten.
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Pages' });
  await expect(panel.getByRole('button', { name: /^Page \d$/ })).toHaveCount(2);
  await panel.getByRole('button', { name: 'Actions for page 2' }).click();
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages!.map((p) => p.id), { timeout: 8_000 }).toEqual([p2, p1]);
  expect(JSON.stringify((await note(context.request, id)).elements)).toBe(before);

  // Undo puts the order back.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages!.map((p) => p.id), { timeout: 8_000 }).toEqual([p1, p2]);

  // Duplicate page 1: a third page with a copy of its ink.
  await panel.getByRole('button', { name: 'Actions for page 1' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate page' }).click();
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages!.length, { timeout: 8_000 }).toBe(3);
  n = await note(context.request, id);
  const copyPage = n.canvasSettings.pages![1].id;
  const copy = n.elements.find((e) => e.page === copyPage)!;
  const original = n.elements.find((e) => e.page === p1)!;
  expect(copy.id).not.toBe(original.id);
  expect(copy.y).toBeCloseTo(original.y, 1);

  // Template of one page.
  await panel.getByRole('button', { name: 'Actions for page 3' }).click();
  await page.getByRole('menuitem', { name: 'Template' }).click();
  await page.getByRole('menuitemradio', { name: 'Grid' }).click();
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages![2].template, { timeout: 8_000 }).toBe('grid');

  // Delete the copy: its ink goes too; Undo in the toast brings both back.
  await panel.getByRole('button', { name: 'Actions for page 2' }).click();
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect.poll(async () => (await note(context.request, id)).elements.length, { timeout: 8_000 }).toBe(2);
  expect((await note(context.request, id)).canvasSettings.pages!.map((p) => p.id)).toEqual([p1, p2]);
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await note(context.request, id)).elements.length, { timeout: 8_000 }).toBe(3);
  expect((await note(context.request, id)).canvasSettings.pages!.map((p) => p.id)).toEqual([p1, copyPage, p2]);

  // The toast's Undo reverts the delete only: with a newer edit on top, it leaves that edit alone.
  await panel.getByRole('button', { name: 'Actions for page 2' }).click();
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages!.length, { timeout: 8_000 }).toBe(2);
  await panel.getByRole('button', { name: 'Actions for page 1' }).click();
  await page.getByRole('menuitem', { name: 'Template' }).click();
  await page.getByRole('menuitemradio', { name: 'Dots' }).click();
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages![0].template, { timeout: 8_000 }).toBe('dots');
  await page.locator('[data-sonner-toast]').filter({ hasText: 'Page 2 deleted' }).getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Newer edits came after it' })).toBeVisible();
  await page.waitForTimeout(800);
  expect((await note(context.request, id)).canvasSettings.pages!.map((p) => p.template)).toEqual(['dots', 'grid']);
  // Undoing in order still gets everything back.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages!.map((p) => p.id), { timeout: 8_000 }).toEqual([p1, copyPage, p2]);
  expect((await note(context.request, id)).canvasSettings.pages![0].template).toBe('ruled');

  // Tapping a page in the panel goes there.
  await panel.getByRole('button', { name: 'Page 3', exact: true }).click();
  await expect(pill(page)).toHaveText(/3\s*\/ 3/);

  // After a reload everything is where it was.
  await page.reload();
  await expect(pill(page)).toHaveText(/\d\s*\/ 3/);
  await page.keyboard.press('Home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('PageUp');
  await expect(pill(page)).toHaveText(/1\s*\/ 3/);
  await page.keyboard.press('PageDown');
  await expect(pill(page)).toHaveText(/2\s*\/ 3/);
});

test('the "Add page" tile under the last page adds a page', async ({ page, context }) => {
  await signIn(context, { googleId: `nb-tile-${Date.now()}` });
  const id = await createNotebook(context.request, 'dots');
  await page.goto(`/notes/${id}`);
  await expect(pill(page)).toHaveText(/1\s*\/ 1/);
  // Scroll to the bottom of the notebook, where the tile is.
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + 600, box.y + 400);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
  await page.waitForTimeout(300);
  // The tile sits just below the page: find it by scanning for the dashed area from the bottom up.
  const added = await page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, bottom: r.bottom };
  });
  let ok = false;
  for (let y = added.bottom - 120; y > added.bottom - 360 && !ok; y -= 24) {
    await page.mouse.click(added.x, y);
    await page.waitForTimeout(150);
    ok = ((await pill(page).textContent()) ?? '').includes('/ 2');
  }
  expect(ok).toBe(true);
  await expect.poll(async () => (await note(context.request, id)).canvasSettings.pages!.length, { timeout: 8_000 }).toBe(2);
  expect((await note(context.request, id)).canvasSettings.pages![1].template).toBe('dots');
  expect((await note(context.request, id)).elements).toHaveLength(0);
});

test('export: all pages as one PDF, and a JSON that re-imports as the same notebook', async ({ page, context }) => {
  await signIn(context, { googleId: `nb-export-${Date.now()}` });
  const id = await createNotebook(context.request);
  await page.goto(`/notes/${id}`);
  await drawStroke(page, [400, 300], [700, 340]);
  await page.getByRole('button', { name: 'Add a page' }).click();
  await page.waitForTimeout(700);
  await drawStroke(page, [400, 300], [700, 380]);
  await saved(page);

  await page.getByRole('button', { name: 'Note options' }).click();
  await page.getByRole('menuitem', { name: 'Export' }).click();
  const pdfDownload = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'All pages (PDF)' }).click();
  const pdf = await pdfDownload;
  expect(pdf.suggestedFilename()).toBe('Lecture-notes.pdf');
  const bytes = fs.readFileSync((await pdf.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.toString('latin1')).toContain('/Count 2');
  expect(bytes.toString('latin1')).toContain('/MediaBox [0 0 595.28 841.89]');

  await page.getByRole('button', { name: 'Note options' }).click();
  await page.getByRole('menuitem', { name: 'Export' }).click();
  const jsonDownload = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Editable file (JSON)' }).click();
  const json = JSON.parse(fs.readFileSync((await (await jsonDownload).path())!, 'utf8')) as { elements: El[]; canvasSettings: Settings };
  const server = await note(context.request, id);
  expect(json.canvasSettings.pages).toEqual(server.canvasSettings.pages);
  expect(json.elements.map((e) => [e.id, e.page, e.y]).sort()).toEqual(server.elements.map((e) => [e.id, e.page, e.y]).sort());

  // Import it back: a new notebook with the same pages and ink.
  const file = (await (await jsonDownload).path())!;
  await page.getByRole('button', { name: 'Note options' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Import a JSON note/ }).click();
  await (await chooser).setFiles({ name: 'lecture.json', mimeType: 'application/json', buffer: fs.readFileSync(file) });
  await expect(page).not.toHaveURL(new RegExp(`${id}$`), { timeout: 10_000 });
  const newId = page.url().split('/').pop()!;
  const imported = await note(context.request, newId);
  expect(imported.canvasSettings.pages).toEqual(server.canvasSettings.pages);
  expect(imported.elements).toHaveLength(2);
  await expect(pill(page)).toHaveText(/\d\s*\/ 2/);
});

test.describe('iPad', () => {
  test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });
  test('pencil writes on the page; a finger scrolls to the next page and never draws', async ({ page, context }) => {
    await signIn(context, { googleId: `nb-pencil-${Date.now()}` });
    const id = await createNotebook(context.request);
    const res = await context.request.patch(`${ORIGIN}/notes/api/notes/${id}`, {
      data: { canvasSettings: { background: '#ffffff', layout: 'pages', pageSize: 'a4', pages: [{ id: 'p1', template: 'ruled' }, { id: 'p2', template: 'ruled' }, { id: 'p3', template: 'grid' }] } },
    });
    expect(res.ok()).toBeTruthy();
    await page.goto(`/notes/${id}`);
    await expect(pill(page)).toHaveText(/1\s*\/ 3/);
    const cdp = await context.newCDPSession(page);
    const pts = Array.from({ length: 20 }, (_, i) => [200 + i * 15, 400 + Math.sin(i / 2) * 10] as const);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pts[0][0], y: pts[0][1], button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen', force: 0.5 });
    for (const [x, y] of pts.slice(1)) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1, pointerType: 'pen', force: 0.5 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pts[19][0], y: pts[19][1], button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen', force: 0 });
    await expect.poll(async () => (await note(context.request, id)).elements.map((e) => e.page), { timeout: 8_000 }).toEqual(['p1']);

    // A long finger swipe up scrolls down the notebook (with momentum) and writes nothing.
    for (let k = 0; k < 2; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 400, y: 1000, id: 0 }] });
      for (let i = 1; i <= 16; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 400, y: 1000 - i * 50, id: 0 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await expect.poll(async () => ((await pill(page).textContent()) ?? '').replace(/\s/g, ''), { timeout: 5_000 }).not.toBe('1/3');
    await page.waitForTimeout(1000);
    expect((await note(context.request, id)).elements).toHaveLength(1);
  });
});

test('the server refuses broken page lists', async ({ context }) => {
  await signIn(context, { googleId: `nb-api-${Date.now()}` });
  const id = await createNotebook(context.request);
  const bad = [
    { background: '#ffffff', layout: 'pages', pageSize: 'a4', pages: [] },
    { background: '#ffffff', layout: 'pages', pageSize: 'a5', pages: [{ id: 'a', template: 'ruled' }] },
    { background: '#ffffff', layout: 'pages', pageSize: 'a4', pages: [{ id: 'a', template: 'ruled' }, { id: 'a', template: 'grid' }] },
    { background: '#ffffff', layout: 'pages', pageSize: 'a4', pages: [{ id: 'a', template: 'music' }] },
    { background: '#ffffff', pages: [{ id: 'a', template: 'ruled' }] },
  ];
  for (const canvasSettings of bad) {
    const res = await context.request.patch(`${ORIGIN}/notes/api/notes/${id}`, { data: { canvasSettings } });
    expect(res.status(), JSON.stringify(canvasSettings)).toBe(400);
  }
  const res = await context.request.patch(`${ORIGIN}/notes/api/notes/${id}`, { data: { ops: { upsert: [{ id: 'x', type: 'text', x: 0, y: 0, text: 'hi', fontSize: 20, color: '#000', page: 42 }] } } });
  expect(res.status()).toBe(400);
});

test('home-screen app: manifest, icon, and a service worker that opens notes offline', async ({ page, context }) => {
  const manifest = await context.request.get(`${ORIGIN}/notes/manifest.json`);
  expect(manifest.ok()).toBeTruthy();
  const m = (await manifest.json()) as { display: string; start_url: string; scope: string; icons: Array<{ src: string }> };
  expect(m.display).toBe('standalone');
  expect(m.start_url).toBe('/notes');
  for (const icon of m.icons) expect((await context.request.get(`${ORIGIN}${icon.src}`)).ok(), icon.src).toBeTruthy();
  const sw = await context.request.get(`${ORIGIN}/notes/sw.js`);
  expect(sw.ok()).toBeTruthy();
  expect(sw.headers()['service-worker-allowed']).toBe('/notes');

  await signIn(context, { googleId: `nb-offline-${Date.now()}` });
  const id = await createNotebook(context.request);
  await page.goto('/notes');
  await expect(page.locator(`[data-frame="${id}"]`)).toBeVisible();
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /apple-touch-icon\.png/);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  // Open the notebook once (that page is now kept), then go offline.
  await page.goto(`/notes/${id}`);
  await expect(pill(page)).toBeVisible();
  await page.waitForTimeout(500);
  await page.goto('/notes');
  await expect(page.locator(`[data-frame="${id}"]`)).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(`[data-frame="${id}"]`)).toBeVisible({ timeout: 15_000 });
  await page.goto(`/notes/${id}`);
  await expect(pill(page)).toHaveText(/1\s*\/ 1/, { timeout: 15_000 });
  await context.setOffline(false);
});
