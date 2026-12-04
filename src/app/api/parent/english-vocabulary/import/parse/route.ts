import { NextRequest, NextResponse } from 'next/server';
import { hasParentSession } from '@/lib/parentAuth';
import { suggestImportMapping } from '@/lib/vocabulary/importPlan';
import { vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { MAX_UPLOAD_BYTES, readSpreadsheet } from '@/lib/server/vocabulary/spreadsheet';
import { PublicRequestError, readLimitedBody } from '@/lib/server/http/requestValidation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Step 1 of the import: read the uploaded file (raw request body) into tables
// and suggest a column mapping. Nothing is stored.
export async function POST(req: NextRequest) {
  if (!await hasParentSession()) return NextResponse.json({ message: 'Ligipääs puudub.' }, { status: 401 });
  // The 5 MB limit holds while reading, also without Content-Length
  // (audit 4.12 P3: a chunked upload was buffered whole before the check).
  try {
    const buffer = Buffer.from(await readLimitedBody(req, MAX_UPLOAD_BYTES) ?? new Uint8Array());
    let fileName = '';
    try {
      fileName = decodeURIComponent(req.headers.get('x-file-name') ?? '').slice(0, 200);
    } catch {
      fileName = '';
    }
    const file = readSpreadsheet(buffer, fileName);
    return NextResponse.json({
      format: file.format,
      sheets: file.sheets.map((sheet) => ({ name: sheet.name, rows: sheet.rows, error: sheet.error ?? null, suggestedMapping: suggestImportMapping(sheet.rows, sheet.name) }))
    });
  } catch (error) {
    if (error instanceof PublicRequestError && error.status === 413) return NextResponse.json({ message: 'Fail on suurem kui 5 MB.' }, { status: 413 });
    return vocabErrorResponse(error);
  }
}
