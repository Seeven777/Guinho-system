-- Guinho System — 004: remoção definitiva da Wallet e de legados.
-- Idempotente. Aplique DEPOIS de 001/002/003, na mesma branch do app:
--   psql "$DATABASE_URL" -f neon/004_remove_wallet.sql
--
-- Decisão de 23/12/2026: sem conta Apple/Google para passes, o recurso saiu
-- do produto. Fidelidade continua interna (carimbos) e o link público
-- continua escopado a UMA OS. Esta migration só apaga objetos que não são
-- mais usados; não toca OS, itens, pagamentos, estoque ou carimbos.

DROP INDEX IF EXISTS ix_wallet_devices_serial;
DROP INDEX IF EXISTS ix_wallet_passes_customer;
DROP TABLE IF EXISTS wallet_devices;
DROP TABLE IF EXISTS wallet_passes;

-- Link público antigo por cliente e código genérico legado.
DROP INDEX IF EXISTS ix_customers_token;
ALTER TABLE customers
  DROP COLUMN IF EXISTS public_token_hash,
  DROP COLUMN IF EXISTS token_created_at,
  DROP COLUMN IF EXISTS token_revoked_at;

ALTER TABLE service_orders
  DROP COLUMN IF EXISTS client_code_hash,
  DROP COLUMN IF EXISTS code_generated_at;

-- Coordenadas só serviam à proximidade do cartão removido.
ALTER TABLE workshop_settings
  DROP COLUMN IF EXISTS latitude,
  DROP COLUMN IF EXISTS longitude;
