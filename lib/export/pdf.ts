// A small PDF writer: one JPEG per page, each filling its page. Enough for
// exporting a notebook to print, share, or hand in, with no dependency.

export interface PdfPage {
  /** JPEG bytes. */
  jpeg: Uint8Array;
  /** Pixel size of the JPEG. */
  width: number;
  height: number;
  /** Page size in PDF points (1/72 inch). */
  pointsW: number;
  pointsH: number;
}

const enc = new TextEncoder();
const num = (n: number) => (Math.round(n * 100) / 100).toString();

export function buildPdf(pages: PdfPage[], title = 'notes'): Blob {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? enc.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  // Objects: 1 catalog, 2 page tree, 3 info, then 3 per page (page, contents, image).
  const firstPage = 4;
  const ids = pages.map((_, i) => ({ page: firstPage + i * 3, content: firstPage + i * 3 + 1, image: firstPage + i * 3 + 2 }));
  const total = firstPage + pages.length * 3;

  push('%PDF-1.4\n%âãÏÓ\n');
  object(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () => push(`<< /Type /Pages /Count ${pages.length} /Kids [${ids.map((x) => `${x.page} 0 R`).join(' ')}] >>`));
  // PDF strings: keep it to printable ASCII so no escaping surprises.
  const safeTitle = title.replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '') || 'notes';
  object(3, () => push(`<< /Title (${safeTitle}) /Producer (yoshik.xyz/notes) >>`));

  pages.forEach((p, i) => {
    const id = ids[i];
    const draw = `q ${num(p.pointsW)} 0 0 ${num(p.pointsH)} 0 0 cm /Im0 Do Q`;
    object(id.page, () =>
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.pointsW)} ${num(p.pointsH)}] /Resources << /XObject << /Im0 ${id.image} 0 R >> >> /Contents ${id.content} 0 R >>`),
    );
    object(id.content, () => {
      push(`<< /Length ${enc.encode(draw).length} >>\nstream\n`);
      push(draw);
      push('\nendstream');
    });
    object(id.image, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream');
    });
  });

  const xref = length;
  let table = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let id = 1; id < total; id++) table += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

export async function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.86): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('JPEG encoding failed'))), 'image/jpeg', quality));
  return new Uint8Array(await blob.arrayBuffer());
}
