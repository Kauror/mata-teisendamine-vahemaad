import { NextRequest, NextResponse } from 'next/server';
import { readJsonObjectRequest } from '@/lib/server/http/jsonRequest';
import { publicErrorResponse } from '@/lib/server/http/responses';
import { withParent } from '@/lib/server/http/parentGuard';
import { AssignmentMode, deleteTaskTemplate, RecurrenceType, updateTaskTemplate } from '@/lib/tasks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const PUT = withParent(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const taskId = Number(id);
  if (!Number.isInteger(taskId)) return NextResponse.json({ message: 'Vale tegevus.' }, { status: 400 });
  try {
    const jsonBody = await readJsonObjectRequest(req);
    if (jsonBody instanceof NextResponse) return jsonBody;
    const body = jsonBody;
    updateTaskTemplate(taskId, {
      title: String(body.title || ''),
      points: Number(body.points || 1),
      assignmentMode: body.assignmentMode as AssignmentMode,
      recurrenceType: body.recurrenceType as RecurrenceType,
      selectedWeekdays: Array.isArray(body.selectedWeekdays) ? body.selectedWeekdays.map(Number) : [],
      startDate: typeof body.startDate === 'string' && body.startDate ? body.startDate : null,
      onceDate: typeof body.onceDate === 'string' && body.onceDate ? body.onceDate : null,
      requiresApproval: Boolean(body.requiresApproval)
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return publicErrorResponse(error, 'Tegevust ei saanud salvestada.', 400);
  }
});

export const DELETE = withParent(async (_: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const taskId = Number(id);
  if (!Number.isInteger(taskId)) return NextResponse.json({ message: 'Vale tegevus.' }, { status: 400 });
  deleteTaskTemplate(taskId);
  return NextResponse.json({ ok: true });
});
