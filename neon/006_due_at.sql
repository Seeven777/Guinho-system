-- Prazo real com data e hora (America/Sao_Paulo na exibição).
-- due_date continua como compatibilidade (dia do prazo).
ALTER TABLE service_orders
  ADD COLUMN IF NOT EXISTS due_at timestamptz;

-- Prazo antigo só com data vira 18:00 da oficina naquele dia.
UPDATE service_orders
   SET due_at = (due_date + time '18:00') AT TIME ZONE 'America/Sao_Paulo'
 WHERE due_at IS NULL
   AND due_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_orders_due_at
  ON service_orders (due_at)
  WHERE status <> 'entregue_paga';
