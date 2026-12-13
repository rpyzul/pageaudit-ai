import { NextResponse } from 'next/server';
import { CreateAuditRecordSchema } from '@/lib/audit-schema';
import { getAuditStore } from '@/lib/audit-store';
import { logServerEvent } from '@/lib/logger';

export async function GET(): Promise<NextResponse> {
  try {
    const store = getAuditStore();
    const audits = await store.list();
    return NextResponse.json({ audits }, { status: 200 });
  } catch {
    logServerEvent('error', 'audits_api_error', {
      route: '/api/audits',
      status: 500,
      code: 'STORE_READ_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to load audit history.', code: 'STORE_READ_ERROR' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = CreateAuditRecordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Validation failed for audit record.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  try {
    const store = getAuditStore();
    const record = await store.create(parsed.data);
    return NextResponse.json({ audit: record }, { status: 201 });
  } catch {
    logServerEvent('error', 'audits_api_error', {
      route: '/api/audits',
      status: 500,
      code: 'STORE_WRITE_ERROR',
    });
    return NextResponse.json(
      { error: 'Failed to save audit record.', code: 'STORE_WRITE_ERROR' },
      { status: 500 },
    );
  }
}
