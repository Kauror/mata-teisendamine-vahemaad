import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/parent/english-vocabulary/import/parse/route';
import { MAX_UPLOAD_BYTES } from '@/lib/server/vocabulary/spreadsheet';

// Audit 4.12 P3: the 5 MB limit was only checked against Content-Length, so a
// chunked upload (no Content-Length) was read whole into memory first.

vi.mock('@/lib/parentAuth', () => ({ hasParentSession: async () => true }));

function chunkedUpload(totalBytes: number, chunkBytes = 256 * 1024) {
  let sent = 0;
  const pulled = { chunks: 0 };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= totalBytes) return controller.close();
      const size = Math.min(chunkBytes, totalBytes - sent);
      sent += size;
      pulled.chunks += 1;
      controller.enqueue(new Uint8Array(size).fill(0x61));
    }
  });
  const request = new NextRequest('https://example.test/api/parent/english-vocabulary/import/parse', {
    method: 'POST',
    body: stream,
    // Stream body: Node's fetch needs duplex for a stream body.
    duplex: 'half',
    headers: { 'x-file-name': 'sonad.csv' }
  });
  return { request, pulled };
}

describe('POST /api/parent/english-vocabulary/import/parse', () => {
  it('refuses an oversized chunked upload with 413 and stops reading it', async () => {
    const { request, pulled } = chunkedUpload(MAX_UPLOAD_BYTES * 4);
    expect(request.headers.get('content-length')).toBeNull();
    const response = await POST(request);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ message: 'Fail on suurem kui 5 MB.' });
    // Stopped just past 5 MB, not after reading all 20 MB.
    expect(pulled.chunks).toBeLessThanOrEqual(MAX_UPLOAD_BYTES / (256 * 1024) + 2);
  });

  it('still refuses a declared oversized upload before reading', async () => {
    const response = await POST(new NextRequest('https://example.test/api/parent/english-vocabulary/import/parse', {
      method: 'POST',
      body: 'x',
      headers: { 'content-length': String(MAX_UPLOAD_BYTES + 1) }
    }));
    expect(response.status).toBe(413);
  });

  it('reads a small chunked CSV upload as before', async () => {
    const csv = new TextEncoder().encode('english,estonian\ncat,kass\ndog,koer\n');
    const request = new NextRequest('https://example.test/api/parent/english-vocabulary/import/parse', {
      method: 'POST',
      body: new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(csv); controller.close(); } }),
      // Stream body: Node's fetch needs duplex for a stream body.
      duplex: 'half',
      headers: { 'x-file-name': 'sonad.csv' }
    });
    const response = await POST(request);
    expect(response.status).toBe(200);
    const body = await response.json() as { format: string; sheets: Array<{ rows: Array<Array<{ v: unknown }>> }> };
    expect(body.sheets[0].rows.map((row) => row.map((cell) => cell.v))).toEqual([['english', 'estonian'], ['cat', 'kass'], ['dog', 'koer']]);
  });
});
