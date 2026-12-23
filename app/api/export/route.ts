import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/access';
import { audit } from '@/lib/db';
import { getPanelState } from '@/lib/server-data';
import { STATUS_LABEL, csvCell, formatBRL, orderTotals, todayInSaoPaulo } from '@/lib/pure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Backup/exportação — só admin. ?format=json (padrão) ou csv (OS). */
export async function GET(request: Request) {
  const access = await requireAdmin();
  if ('error' in access) return access.error;
  const format = new URL(request.url).searchParams.get('format') || 'json';
  if (format !== 'json' && format !== 'csv') {
    return NextResponse.json({ error: 'Formato inválido. Use json ou csv.' }, { status: 400 });
  }
  const stamp = todayInSaoPaulo();

  try {
    const state = await getPanelState(access.profile);
    if (format === 'csv') {
      const header = [
        'cliente', 'whatsapp', 'placa', 'modelo', 'status', 'prazo', 'criada_em',
        'total_aprovado', 'pago', 'saldo', 'total_aprovado_centavos', 'pago_centavos', 'saldo_centavos', 'exemplo',
      ];
      const lines = [header.join(';')];
      for (const o of state.orders) {
        const totals = orderTotals(o.items, o.paid_cents);
        lines.push(
          [
            o.customer_name, o.whatsapp || '', o.plate || '', o.model || '',
            STATUS_LABEL[o.status], o.due_at || o.due_date || '', o.created_at.slice(0, 10),
            formatBRL(totals.approvedCents), formatBRL(totals.paidCents),
            formatBRL(totals.balanceCents), totals.approvedCents, totals.paidCents,
            totals.balanceCents, o.is_example ? 'sim' : 'nao',
          ].map(csvCell).join(';'),
        );
      }
      await audit(access.profile.id, 'export.csv', { orders: state.orders.length });
      return new NextResponse('﻿' + lines.join('\r\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="guinho-os-${stamp}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const { profile, ...rest } = state;
    void profile;
    await audit(access.profile.id, 'export.json', { orders: state.orders.length });
    return new NextResponse(
      JSON.stringify({ schema_version: 1, exported_at: new Date().toISOString(), ...rest }, null, 2),
      {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="guinho-backup-${stamp}.json"`,
          'Cache-Control': 'no-store',
        },
      },
    );
  } catch (e) {
    console.error('[export] erro', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Não foi possível exportar.' }, { status: 500 });
  }
}
