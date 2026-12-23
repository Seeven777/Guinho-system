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
