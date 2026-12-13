import { withOwner } from '@/lib/http';
import { createNote, listNotes } from '@/lib/notes/store';

// GET /api/notes — the owner's notes (summaries, newest edit first); ?trash=1 lists Recently deleted
export const GET = withOwner(async (owner, req) => {
  const trash = new URL(req.url).searchParams.get('trash') === '1';
  return Response.json({ notes: await listNotes(owner, { trash }) });
});

// POST /api/notes — create a note; body { title?, notebook? { template, pageSize, background } } is optional
export const POST = withOwner(async (owner, req) => {
  let body: { title?: unknown; notebook?: unknown } = {};
  try {
    body = ((await req.json()) as typeof body) ?? {};
  } catch {
    /* no body = default title */
  }
  const notebook = body.notebook && typeof body.notebook === 'object' ? (body.notebook as Record<string, unknown>) : undefined;
  return Response.json(await createNote(owner, body.title, { notebook }), { status: 201 });
});
