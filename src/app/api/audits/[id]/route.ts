import { NextResponse } from 'next/server';
import { getAuditStore } from '@/lib/audit-store';
import { logServerEvent } from '@/lib/logger';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function DELETE(
  _request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { id } = await context.params;

  try {
    const store = getAuditStore();
    const deleted = await store.remove(id);
    if (!deleted) {
      return NextResponse.json(
        { error: 'Audit record not found.', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ deleted: true, id }, { status: 200 });
  } catch {
    logServerEvent('error', 'audits_api_error', {
      route: '/api/audits/[id]',
      status: 500,
      code: 'STORE_WRITE_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to delete audit record.', code: 'STORE_WRITE_ERROR' },
      { status: 500 },
    );
  }
}
