-- Guinho System — schema inicial (idempotente: pode rodar mais de uma vez)
-- Já inclui customers/fidelidade interna e o link público /c/<token>
-- escopado a UMA OS. Bancos antigos aplicam 002, 003 e 004 em ordem.
-- Aplique no Neon SQL Editor, na MESMA branch usada pelo app,
-- ou com: psql "$DATABASE_URL" -f neon/001_init.sql
-- Requer Neon Auth habilitado na branch (cria o schema neon_auth).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- perfis
-- Só quem tem app_profile ativo acessa o painel. Signup no Neon Auth,
-- sozinho, não concede acesso nenhum.
CREATE TABLE IF NOT EXISTS app_profiles (
  auth_user_id text PRIMARY KEY,
  full_name    text NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 120),
  email        text NOT NULL,
  role         text NOT NULL DEFAULT 'operator' CHECK (role IN ('admin','operator')),
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_app_profiles_email ON app_profiles (lower(email));

-- ---------------------------------------------------------------- convites
-- Token guardado só como hash SHA-256. O link é mostrado uma única vez.
CREATE TABLE IF NOT EXISTS access_invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL,
  full_name   text NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 120),
  role        text NOT NULL DEFAULT 'operator' CHECK (role IN ('admin','operator')),
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  created_by  text NOT NULL REFERENCES app_profiles(auth_user_id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  accepted_by text,
  revoked_at  timestamptz
);
CREATE INDEX IF NOT EXISTS ix_invites_email ON access_invitations (lower(email));
CREATE INDEX IF NOT EXISTS ix_invites_pending
  ON access_invitations (expires_at) WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- ---------------------------------------------------------------- ajustes da oficina (linha única)
CREATE TABLE IF NOT EXISTS workshop_settings (
  id                    int PRIMARY KEY CHECK (id = 1),
  workshop_name         text NOT NULL DEFAULT 'Guinho Moto Peças',
  whatsapp              text,               -- só dígitos com DDI/DDD; null = não configurado
  pix_key               text,               -- null = não configurado
  pix_receiver_name     text,
  address               text NOT NULL DEFAULT 'R. Djalma Rodrigues dos Santos, Francisco Morato - SP, CEP 07957-080',
  maps_url              text NOT NULL DEFAULT 'https://maps.app.goo.gl/gpvpnBJ9eSwNGgyZ7?g_st=ic',
  hours_text            text NOT NULL DEFAULT 'Seg–sáb 09:00–19:00 · Dom 09:00–12:00',
  loyalty_goal          int NOT NULL DEFAULT 10 CHECK (loyalty_goal BETWEEN 2 AND 50),
  loyalty_reward        text NOT NULL DEFAULT 'Troca de óleo',
  loyalty_stamp_on      text NOT NULL DEFAULT 'paid' CHECK (loyalty_stamp_on IN ('paid','ready')),
  alerts_enabled        boolean NOT NULL DEFAULT true,
  default_stock_minimum int NOT NULL DEFAULT 2 CHECK (default_stock_minimum >= 0),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  updated_by            text
);

-- Seed idempotente: só dados públicos já conhecidos. Nada de telefone/Pix/preço inventado.
INSERT INTO workshop_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- clientes
-- Identidade persistente interna do cliente, separada da OS: sobrevive a
-- várias OS e acumula os carimbos. Reutilizado pelo WhatsApp normalizado;
-- sem WhatsApp, cada OS ganha identidade própria (nunca fundimos só pelo
-- nome). Não é porta pública: o link /c/<token> pertence à OS.
CREATE TABLE IF NOT EXISTS customers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  whatsapp          text,               -- só dígitos com DDI/DDD; NUNCA público
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_customers_whatsapp
  ON customers (whatsapp) WHERE whatsapp IS NOT NULL;
-- ---------------------------------------------------------------- ordens de serviço
CREATE TABLE IF NOT EXISTS service_orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id      uuid REFERENCES customers(id) ON DELETE SET NULL,
  customer_name    text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 120),
  whatsapp         text,                    -- só dígitos; nunca exposto ao cliente público
  plate            text CHECK (plate IS NULL OR char_length(plate) <= 12),
  model            text CHECK (model IS NULL OR char_length(model) <= 80),
  complaint        text CHECK (complaint IS NULL OR char_length(complaint) <= 1000),
  notes            text CHECK (notes IS NULL OR char_length(notes) <= 1000),
  status           text NOT NULL DEFAULT 'chegou'
                   CHECK (status IN ('chegou','diagnosticando','aguardando_aprovacao',
                                     'aguardando_peca','em_servico','pronta','entregue_paga')),
  due_date         date,
  due_at           timestamptz,
  -- Link público DESTA OS (QR/WhatsApp): só o hash SHA-256 fica no banco.
  public_token_hash text,
  token_created_at timestamptz,
  token_revoked_at timestamptz,
  -- "Não sei o modelo ainda": escolha explícita, modelo fica null.
  vehicle_unspecified boolean NOT NULL DEFAULT false
    CHECK (NOT vehicle_unspecified OR model IS NULL),
  is_example       boolean NOT NULL DEFAULT false,
  created_by       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  delivered_at     timestamptz
);
CREATE INDEX IF NOT EXISTS ix_orders_status ON service_orders (status, status_changed_at DESC);
CREATE INDEX IF NOT EXISTS ix_orders_created ON service_orders (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_orders_due ON service_orders (due_date) WHERE status <> 'entregue_paga';
CREATE INDEX IF NOT EXISTS ix_orders_due_at ON service_orders (due_at) WHERE status <> 'entregue_paga';
CREATE INDEX IF NOT EXISTS ix_orders_example ON service_orders (is_example) WHERE is_example;
-- Compat: banco antigo reexecutando o 001 ganha a coluna (backfill é no 002).
ALTER TABLE service_orders
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS public_token_hash text,
  ADD COLUMN IF NOT EXISTS token_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS token_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS vehicle_unspecified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS due_at timestamptz;
CREATE INDEX IF NOT EXISTS ix_orders_customer ON service_orders (customer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ix_orders_public_token
  ON service_orders (public_token_hash) WHERE public_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_orders_public_token_active
  ON service_orders (public_token_hash)
  WHERE public_token_hash IS NOT NULL AND token_revoked_at IS NULL;

-- ---------------------------------------------------------------- itens do orçamento
CREATE TABLE IF NOT EXISTS order_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id         uuid NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
  kind             text NOT NULL DEFAULT 'servico' CHECK (kind IN ('servico','peca')),
  description      text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 160),
  origin           text NOT NULL DEFAULT 'oficina'
                   CHECK (origin IN ('oficina','cliente_online','cliente_loja')),
  quantity         int NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 999),
  unit_price_cents int NOT NULL DEFAULT 0 CHECK (unit_price_cents >= 0),
  approval         text NOT NULL DEFAULT 'pendente'
                   CHECK (approval IN ('pendente','aprovado','recusado')),
  decided_at       timestamptz,
  decided_by       text CHECK (decided_by IS NULL OR decided_by IN ('cliente','oficina')),
  sort_order       int NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_items_order ON order_items (order_id, sort_order, created_at);

-- ---------------------------------------------------------------- estoque curto
CREATE TABLE IF NOT EXISTS stock_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  quantity      int NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  min_quantity  int NOT NULL DEFAULT 2 CHECK (min_quantity >= 0),
  unit          text NOT NULL DEFAULT 'un' CHECK (char_length(unit) <= 12),
  is_example    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_stock_name ON stock_items (lower(name));

-- ---------------------------------------------------------------- catálogo de serviços (atalhos, sem preço inventado)
CREATE TABLE IF NOT EXISTS service_catalog (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  kind                text NOT NULL DEFAULT 'servico' CHECK (kind IN ('servico','peca')),
  default_price_cents int CHECK (default_price_cents IS NULL OR default_price_cents >= 0),
  is_active           boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_catalog_name ON service_catalog (lower(name));

INSERT INTO service_catalog (name, kind) VALUES
  ('Revisão completa','servico'),
  ('Troca de óleo','servico'),
  ('Troca de pastilha de freio','servico'),
  ('Troca de relação (corrente, coroa e pinhão)','servico'),
  ('Troca de pneu','servico'),
  ('Diagnóstico elétrico','servico'),
  ('Limpeza de carburador / injeção','servico'),
  ('Troca de bateria','servico')
ON CONFLICT (lower(name)) DO NOTHING;

-- ---------------------------------------------------------------- pagamentos (registro manual, sem gateway)
CREATE TABLE IF NOT EXISTS payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     uuid NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
  method       text NOT NULL DEFAULT 'pix' CHECK (method IN ('pix','dinheiro','cartao','outro')),
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  note         text CHECK (note IS NULL OR char_length(note) <= 200),
  paid_at      timestamptz NOT NULL DEFAULT now(),
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_payments_order ON payments (order_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS ix_payments_paid_at ON payments (paid_at DESC);

-- ---------------------------------------------------------------- fidelidade
-- customer_id: dono do cartão (identidade persistente). customer_key é a
-- chave legada (telefone só dígitos, senão nome normalizado; contas novas
-- usam 'customer:<uuid>') mantida por compatibilidade.
CREATE TABLE IF NOT EXISTS loyalty_accounts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    uuid REFERENCES customers(id) ON DELETE SET NULL,
  customer_key   text NOT NULL UNIQUE,
  customer_name  text NOT NULL,
  stamps         int NOT NULL DEFAULT 0 CHECK (stamps >= 0),
  total_redeemed int NOT NULL DEFAULT 0 CHECK (total_redeemed >= 0),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loyalty_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES loyalty_accounts(id) ON DELETE CASCADE,
  order_id    uuid REFERENCES service_orders(id) ON DELETE SET NULL,
  type        text NOT NULL CHECK (type IN ('stamp','redeem','adjust')),
  stamps_delta int NOT NULL,
  note        text CHECK (note IS NULL OR char_length(note) <= 200),
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- Um carimbo por OS, no máximo.
CREATE UNIQUE INDEX IF NOT EXISTS ix_loyalty_one_stamp_per_order
  ON loyalty_events (order_id) WHERE type = 'stamp' AND order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_loyalty_events_account ON loyalty_events (account_id, created_at DESC);
ALTER TABLE loyalty_accounts
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES customers(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ix_loyalty_customer
  ON loyalty_accounts (customer_id) WHERE customer_id IS NOT NULL;

-- ---------------------------------------------------------------- auditoria
CREATE TABLE IF NOT EXISTS audit_logs (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id   text,
  action     text NOT NULL,
  details    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_audit_created ON audit_logs (created_at DESC);

-- Notificações Web Push do cliente, vinculadas somente à OS do link.
-- Rotacionar/revogar o link apaga as assinaturas; excluir a OS apaga em cascata.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     uuid NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
  endpoint     text NOT NULL CHECK (char_length(endpoint) BETWEEN 20 AND 2048),
  p256dh       text NOT NULL CHECK (char_length(p256dh) BETWEEN 40 AND 200),
  auth         text NOT NULL CHECK (char_length(auth) BETWEEN 10 AND 100),
  user_agent   text CHECK (user_agent IS NULL OR char_length(user_agent) <= 300),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, endpoint)
);
CREATE INDEX IF NOT EXISTS ix_push_subs_order
  ON push_subscriptions (order_id, created_at);

CREATE TABLE IF NOT EXISTS push_deliveries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  order_id        uuid NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
  event_key       text NOT NULL CHECK (char_length(event_key) BETWEEN 1 AND 200),
  status          text NOT NULL DEFAULT 'reserved'
                  CHECK (status IN ('reserved','sent','failed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz,
  UNIQUE (subscription_id, event_key)
);
CREATE INDEX IF NOT EXISTS ix_push_deliveries_order
  ON push_deliveries (order_id, created_at DESC);
