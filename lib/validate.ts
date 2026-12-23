import { NextResponse } from 'next/server';

export * from './validate-core';

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export const noStore = { 'Cache-Control': 'no-store' } as const;
