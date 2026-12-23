-- Guinho System — 003: link público escopado a UMA OS/veículo.
-- Idempotente. Aplique DEPOIS de 001/002, na mesma branch do app:
--   psql "$DATABASE_URL" -f neon/003_order_scoped_client_link.sql
--
-- Mudança de segurança (feedback de uso em 23/12/2026): o QR/WhatsApp deixa
-- de ser um link persistente do cliente (que mostrava a OS mais recente dele)
-- e passa a ser um token por OS. Quem abre o link vê só o processo daquela
-- moto: sem lista, sem outras OS, sem busca por código genérico.
-- A identidade persistente (customers) continua existindo só internamente
-- para fidelidade/carimbos; ela não é mais uma porta de acesso público.
-- Tokens antigos fora da OS são removidos na migration 004.
--
-- vehicle_unspecified: "não sei o modelo ainda" é uma escolha explícita da
-- oficina (modelo fica null), preservada ao salvar/editar.

ALTER TABLE service_orders
  ADD COLUMN IF NOT EXISTS public_token_hash text,
  ADD COLUMN IF NOT EXISTS token_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS token_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS vehicle_unspecified boolean NOT NULL DEFAULT false;

-- Um token ativo por OS e nenhum token compartilhado entre OS.
CREATE UNIQUE INDEX IF NOT EXISTS ix_orders_public_token
  ON service_orders (public_token_hash)
  WHERE public_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_orders_public_token_active
  ON service_orders (public_token_hash)
  WHERE public_token_hash IS NOT NULL AND token_revoked_at IS NULL;

-- Modelo não especificado não pode coexistir com modelo preenchido.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_orders_vehicle_unspecified'
  ) THEN
    ALTER TABLE service_orders
      ADD CONSTRAINT ck_orders_vehicle_unspecified
      CHECK (NOT vehicle_unspecified OR model IS NULL);
  END IF;
END $$;
