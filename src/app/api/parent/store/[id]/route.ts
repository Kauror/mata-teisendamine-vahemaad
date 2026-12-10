import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { deleteStoreItem, hideStoreItemToday, showStoreItemToday, updateStoreItem } from '@/lib/store';
import { storeItemInputFromBody } from '@/lib/server/http/parentBodies';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function storeId(params: Promise<{ id: string }>) {
  const { id } = await params;
  const itemId = Number(id);
  return Number.isInteger(itemId) ? itemId : null;
}

export const PUT = withParent(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const id = await storeId(params);
  if (!id) return NextResponse.json({ message: 'Vale ese.' }, { status: 400 });
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    updateStoreItem(id, storeItemInputFromBody(jsonBody));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return publicErrorResponse(error, 'Poe eset ei saanud muuta.', 400);
  }
});

export const PATCH = withParent(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const id = await storeId(params);
  if (!id) return NextResponse.json({ message: 'Vale ese.' }, { status: 400 });
  const jsonBody = await readJsonObjectRequest(req);
  if (jsonBody instanceof NextResponse) return jsonBody;
  const body = jsonBody;
  if (body.action === 'hide_today') hideStoreItemToday(id);
  if (body.action === 'show_today') showStoreItemToday(id);
  return NextResponse.json({ ok: true });
});

export const DELETE = withParent(async (_: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = await storeId(params);
  if (!id) return NextResponse.json({ message: 'Vale ese.' }, { status: 400 });
  deleteStoreItem(id);
  return NextResponse.json({ ok: true });
});
