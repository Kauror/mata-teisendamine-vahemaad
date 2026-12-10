import { NextRequest, NextResponse } from 'next/server';
import { IMPORT_JSON_BODY_BYTES, readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { withParent } from '@/lib/server/http/parentGuard';
import { parseImportRows } from '@/lib/vocabulary/importPlan';
import { parseImportMapping, parseImportMode, parseImportTable, vocabErrorResponse } from '@/lib/server/vocabulary/http';
import { commitImport } from '@/lib/server/vocabulary/units';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Step 3: the parent confirmed the preview identified by `planHash`. The plan
// is recomputed and must match, then written in one transaction. Imported
// units are never published automatically.
export const POST = withParent(async (req: NextRequest) => {
  const jsonBody = await readJsonObjectRequest(req, IMPORT_JSON_BODY_BYTES);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody as Record<string, unknown>;
  if (typeof body.planHash !== 'string' || !/^[0-9a-f]{64}$/u.test(body.planHash)) {
    return NextResponse.json({ message: 'Eelvaade puudub.' }, { status: 400 });
  }
  try {
    const parsed = parseImportRows(parseImportTable(body.rows), parseImportMapping(body.mapping));
    const plan = commitImport(parsed, parseImportMode(body.mode), body.planHash, typeof body.fileName === 'string' ? body.fileName : null);
    return NextResponse.json({ totals: plan.totals });
  } catch (error) {
    return vocabErrorResponse(error);
  }
});
