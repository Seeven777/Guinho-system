import type { OrderStatus } from './pure';

export type Role = 'admin' | 'operator';

export type Profile = { id: string; name: string; email: string; role: Role };

export type Settings = {
  workshop_name: string;
  whatsapp: string | null;
  pix_key: string | null;
  pix_receiver_name: string | null;
  address: string;
  maps_url: string;
  hours_text: string;
  loyalty_goal: number;
  loyalty_reward: string;
  loyalty_stamp_on: 'paid' | 'ready';
  alerts_enabled: boolean;
  default_stock_minimum: number;
};

export type OrderItem = {
  id: string;
  order_id: string;
  kind: 'servico' | 'peca';
  description: string;
  origin: 'oficina' | 'cliente_online' | 'cliente_loja';
  quantity: number;
  unit_price_cents: number;
  approval: 'pendente' | 'aprovado' | 'recusado';
  decided_at: string | null;
  decided_by: 'cliente' | 'oficina' | null;
};

export type Payment = {
  id: string;
  order_id: string;
  method: 'pix' | 'dinheiro' | 'cartao' | 'outro';
  amount_cents: number;
  note: string | null;
  paid_at: string;
};

export type Order = {
  id: string;
  customer_id: string | null;
  /** Esta OS tem link público /c/<token> ativo (token puro fica no aparelho). */
  has_public_link: boolean;
  link_revoked: boolean;
  /** Prefixo do hash do token ativo: confere se o QR salvo neste aparelho é o atual. */
  public_link_fingerprint: string | null;
  customer_name: string;
  whatsapp: string | null;
  plate: string | null;
  model: string | null;
  vehicle_unspecified: boolean;
  complaint: string | null;
  notes: string | null;
  status: OrderStatus;
  due_date: string | null;
  due_at: string | null;
  is_example: boolean;
  created_at: string;
  updated_at: string;
  status_changed_at: string;
  delivered_at: string | null;
  items: OrderItem[];
  payments: Payment[];
  paid_cents: number;
};

export type StockItem = {
  id: string;
  name: string;
  quantity: number;
  min_quantity: number;
  unit: string;
  is_example: boolean;
};

export type CatalogItem = {
  id: string;
  name: string;
  kind: 'servico' | 'peca';
  default_price_cents: number | null;
  is_active: boolean;
};

export type LoyaltyAccount = {
  id: string;
  customer_id: string | null;
  customer_key: string;
  customer_name: string;
  stamps: number;
  total_redeemed: number;
  updated_at: string;
};

export type PanelState = {
  profile: Profile;
  settings: Settings;
  orders: Order[];
  stock: StockItem[];
  catalog: CatalogItem[];
  loyalty: LoyaltyAccount[];
  cashTodayCents: number;
  cashTodayCount: number;
  /** URL pública canônica para QR/WhatsApp, quando configurada. */
  public_app_url: string | null;
};
