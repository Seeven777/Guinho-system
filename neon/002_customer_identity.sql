-- Guinho System — 002: identidade interna do cliente e fidelidade.
-- Idempotente: pode rodar mais de uma vez.
-- Aplique DEPOIS do 001_init.sql, na MESMA branch usada pelo app:
--   psql "$DATABASE_URL" -f neon/002_customer_identity.sql
-- ou cole no Neon SQL Editor.
--
-- O que muda:
--   * customers: identidade persistente interna do cliente (separada da OS).
--     O mesmo cliente sobrevive a várias OS e acumula os carimbos.
--   * service_orders.customer_id e loyalty_accounts.customer_id (FK).
--   * O link público pertence à OS (migration 003), nunca ao cliente.
-- Backfill seguro: clientes são reutilizados pelo WhatsApp normalizado.
-- OS sem WhatsApp ganha identidade própria (NUNCA fundimos clientes só pelo
-- nome). Contas de fidelidade antigas com chave 'tel:' são ligadas ao cliente
-- do mesmo telefone; as de chave 'nome:' ficam sem customer_id (continuam
-- resgatáveis/ajustáveis no painel, sem serem fundidas a ninguém).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- clientes
CREATE TABLE IF NOT EXISTS customers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  whatsapp          text,               -- só dígitos com DDI/DDD; NUNCA público
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
-- Um cliente por WhatsApp (quando houver). Sem WhatsApp, identidades separadas.
CREATE UNIQUE INDEX IF NOT EXISTS ix_customers_whatsapp
  ON customers (whatsapp) WHERE whatsapp IS NOT NULL;
-- ---------------------------------------------------------------- vínculos
ALTER TABLE service_orders
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES customers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_orders_customer ON service_orders (customer_id, created_at DESC);

ALTER TABLE loyalty_accounts
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES customers(id) ON DELETE SET NULL;
-- Uma conta de fidelidade por cliente (quando ligada a um cliente).
CREATE UNIQUE INDEX IF NOT EXISTS ix_loyalty_customer
  ON loyalty_accounts (customer_id) WHERE customer_id IS NOT NULL;

-- ---------------------------------------------------------------- backfill
-- 1) Cliente por WhatsApp a partir das OS existentes (nome da OS mais recente).
INSERT INTO customers (name, whatsapp)
SELECT DISTINCT ON (whatsapp) customer_name, whatsapp
  FROM service_orders
 WHERE whatsapp IS NOT NULL
 ORDER BY whatsapp, created_at DESC
ON CONFLICT (whatsapp) WHERE whatsapp IS NOT NULL DO NOTHING;

-- 2) Liga as OS com WhatsApp ao cliente do mesmo número.
UPDATE service_orders o
   SET customer_id = c.id
  FROM customers c
 WHERE o.customer_id IS NULL
   AND o.whatsapp IS NOT NULL
   AND c.whatsapp = o.whatsapp;

-- 3) OS sem WhatsApp: identidade própria por OS (sem fundir por nome).
DO $$
DECLARE
  r record;
  new_customer_id uuid;
BEGIN
  FOR r IN
    SELECT id, customer_name FROM service_orders
     WHERE customer_id IS NULL AND whatsapp IS NULL
     ORDER BY created_at
  LOOP
    INSERT INTO customers (name) VALUES (r.customer_name)
      RETURNING id INTO new_customer_id;
    UPDATE service_orders SET customer_id = new_customer_id WHERE id = r.id;
  END LOOP;
END $$;

-- 4) Fidelidade antiga com chave de telefone: liga ao cliente do mesmo número.
--    Aceita chave com ou sem o DDI 55 (dados antigos).
UPDATE loyalty_accounts la
   SET customer_id = c.id
  FROM customers c
 WHERE la.customer_id IS NULL
   AND la.customer_key LIKE 'tel:%'
   AND (
     c.whatsapp = substring(la.customer_key FROM 5)
     OR c.whatsapp = '55' || substring(la.customer_key FROM 5)
   )
   AND NOT EXISTS (
     SELECT 1 FROM loyalty_accounts other
      WHERE other.customer_id = c.id AND other.id <> la.id
   );
-- Contas 'nome:' ficam de propósito sem customer_id (ver cabeçalho).
