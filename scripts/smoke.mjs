#!/usr/bin/env node
// Smoke sem segredos: estrutura, schema, busca, escopo do cliente e ausência
// de padrões óbvios de segredo. Não acessa rede nem banco.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
let failures = 0;
const check = (label, ok) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`);
  if (!ok) failures += 1;
};

const migration004 = readdirSync(join(root, 'neon')).find((name) => name.startsWith('004_'));
const required = [
  'package.json', 'README.md', '.env.example', '.gitignore',
  'neon/001_init.sql', 'neon/002_customer_identity.sql',
  'neon/003_order_scoped_client_link.sql', 'neon/005_hardening.sql',
  'neon/006_due_at.sql', 'neon/007_push_subscriptions.sql',
  'app/page.tsx', 'app/login/page.tsx',
  'app/convite/page.tsx', 'app/cliente/page.tsx', 'app/c/[token]/page.tsx',
  'app/api/state/route.ts', 'app/api/public/order/route.ts',
  'app/api/orders/[id]/link/route.ts', 'lib/order-link.ts', 'lib/public-order.ts',
  'lib/pure.ts', 'lib/customers.ts', 'lib/public-token.ts',
  'components/panel.tsx', 'components/search-select.tsx', 'components/qr-code.tsx',
  'components/client-tracking.tsx', 'public/sw.js', 'public/icon.svg',
];
for (const file of required) check(`existe ${file}`, existsSync(join(root, file)));
check('existe migration 004 de remoção legada', Boolean(migration004));
const sql005 = readFileSync(join(root, 'neon/005_hardening.sql'), 'utf8');
check('migration 005 convite pendente único',
  sql005.includes('ix_invites_one_pending_per_email'));

const sql = readFileSync(join(root, 'neon/001_init.sql'), 'utf8');
for (const table of [
  'app_profiles', 'access_invitations', 'workshop_settings', 'customers',
  'service_orders', 'order_items', 'stock_items', 'service_catalog', 'payments',
  'loyalty_accounts', 'loyalty_events', 'audit_logs',
]) {
  check(`schema tem ${table}`, sql.includes(`CREATE TABLE IF NOT EXISTS ${table}`));
}
check('schema guarda token só como hash', sql.includes('token_hash'));
check('schema tem link da OS e modelo a confirmar',
  sql.includes('public_token_hash') && sql.includes('vehicle_unspecified'));
check('schema tem prazo real e push por OS',
  sql.includes('due_at') && sql.includes('push_subscriptions')
  && sql.includes('push_deliveries'));
check('schema liga OS e fidelidade ao cliente', sql.includes('customer_id'));
check('seed público da oficina', sql.includes('Guinho Moto Peças') && sql.includes('07957-080'));
check('seed sem Pix inventado', !/pix_key\s*=\s*'/.test(sql));

const sql002 = readFileSync(join(root, 'neon/002_customer_identity.sql'), 'utf8');
check('migration 002 identidade interna idempotente',
  sql002.includes('CREATE TABLE IF NOT EXISTS customers')
  && sql002.includes('ADD COLUMN IF NOT EXISTS customer_id')
  && sql002.includes('customer_id IS NULL'));
check('migration 002 não funde por nome', sql002.includes("'nome:'"));

const sql003 = readFileSync(join(root, 'neon/003_order_scoped_client_link.sql'), 'utf8');
check('migration 003 token por OS',
  sql003.includes('ADD COLUMN IF NOT EXISTS public_token_hash')
  && sql003.includes('vehicle_unspecified'));

if (migration004) {
  const sql004 = readFileSync(join(root, 'neon', migration004), 'utf8');
  check('migration 004 só remove legados',
    (sql004.match(/DROP TABLE IF EXISTS/g) || []).length === 2
    && sql004.includes('DROP COLUMN IF EXISTS latitude'));
}

const envExample = readFileSync(join(root, '.env.example'), 'utf8');
for (const key of [
  'DATABASE_URL', 'DATABASE_NEON_AUTH_BASE_URL', 'NEON_AUTH_COOKIE_SECRET',
  'ADMIN_EMAILS', 'NEXT_PUBLIC_APP_URL',
  'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
]) {
  check(`.env.example tem ${key}`, envExample.includes(key));
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
check('stack Next/React/Neon/QR', Boolean(
  pkg.dependencies.next && pkg.dependencies.react && pkg.dependencies.qrcode
  && pkg.dependencies['@neondatabase/auth']
  && pkg.dependencies['@neondatabase/serverless'],
));

const tracking = readFileSync(join(root, 'components/client-tracking.tsx'), 'utf8');
check('tela do cliente sem fidelidade/código genérico',
  !/carimbo|Seu código|initialCode/.test(tracking));
check('tela do cliente mostra próximo passo', tracking.includes('next_step'));
const clientePage = readFileSync(join(root, 'app/cliente/page.tsx'), 'utf8');
check('/cliente sem busca por código genérico', !/<input|useSearchParams/.test(clientePage));
const publicOrder = readFileSync(join(root, 'lib/public-order.ts'), 'utf8');
check('API pública escopa mutação pela OS do token',
  publicOrder.includes('order_id = $2') && publicOrder.includes('GENERIC_PUBLIC_ERROR'));

const ordersUi = readFileSync(join(root, 'components/orders.tsx'), 'utf8');
check('OS mostra QR para o cliente', ordersUi.includes('Mostrar QR'));
check('QR instrui apontar a câmera',
  ordersUi.includes('Aponte a câmera para ver o processo da sua moto'));
check('mesmo link da OS no QR e no WhatsApp',
  ordersUi.includes('buildOrderLink') && ordersUi.includes('whatsappLink(order.whatsapp, message)'));
check('modelo desconhecido acessível na busca',
  ordersUi.includes('Não sei o modelo ainda') && ordersUi.includes('vehicleDraftReducer'));
check('seleções comuns usam pesquisa',
  (ordersUi.match(/<SearchSelect/g) || []).length >= 10);
check('sem fileira longa de chips/segmented na OS',
  !/filter-chip|className="segmented"|<select/.test(ordersUi));
check('sem atualização de formulário com estado velho',
  !ordersUi.includes('setForm({ ...form'));
check('prazo real editável na OS',
  ordersUi.includes('Escolher data e hora')
  && ordersUi.includes('Sem prazo definido')
  && ordersUi.includes('datetime-local'));
const searchSelect = readFileSync(join(root, 'components/search-select.tsx'), 'utf8');
check('seleção preenchida reabre com alternativas',
  searchSelect.includes('selectionOptionsForReopen')
  && searchSelect.includes('toque em outra para trocar'));
const sw = readFileSync(join(root, 'public/sw.js'), 'utf8');
check('service worker recebe push e abre a moto certa',
  sw.includes("addEventListener('push'") && sw.includes('guinho-push-target'));
const pushCard = readFileSync(join(root, 'components/push-card.tsx'), 'utf8');
check('cliente ativa avisos só com toque e iOS tem passo honesto',
  pushCard.includes('Ativar notificações')
  && pushCard.includes('Adicionar à Tela de Início'));

const panel = readFileSync(join(root, 'components/panel.tsx'), 'utf8');
for (const card of ['MOTOS', 'NOVA OS', 'ESTOQUE', 'CAIXA E FIDELIDADE']) {
  check(`home tem cartão ${card}`, panel.includes(card));
}
check('home sem cartão duplicado de cliente', !panel.includes('card-cliente'));
check('sem barra inferior/FAB duplicado', !/bottom-nav|tab-bar|className="fab"/.test(panel));
check('sem resumo do dia na home', !/Resumo do dia/.test(panel));
check('sino sem contador numérico', panel.includes('bell-dot') && !panel.includes('bell-badge'));

// Varre atrás de segredos óbvios.
const secretPatterns = [
  /postgresql:\/\/[^:\s]+:[^@\s]{8,}@/,
  /sk-[A-Za-z0-9]{20,}/,
  /-----BEGIN (RSA |EC )?PRIVATE KEY-----/,
];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (['node_modules', '.next', '.git'].includes(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|tsx|js|mjs|json|md|sql)$/.test(entry) && entry !== 'package-lock.json') {
      const content = readFileSync(path, 'utf8');
      for (const pattern of secretPatterns) {
        if (pattern.test(content)) check(`sem segredo em ${path.replace(root, '')}`, false);
      }
    }
  }
}
walk(root);
check('varredura de segredos concluída', true);

// Zero emojis/pictogramas na UI.
let emojiFound = [];
for (const dir of ['app', 'components', 'lib']) {
  const scan = (d) => {
    for (const entry of readdirSync(d)) {
      const path = join(d, entry);
      if (statSync(path).isDirectory()) scan(path);
      else if (/\.(ts|tsx|css)$/.test(entry)) {
        const content = readFileSync(path, 'utf8');
        for (const ch of content) {
          if (ch.codePointAt(0) > 0x2500 && /\p{S}/u.test(ch)) {
            emojiFound.push(`${path.replace(root, '')}: ${ch}`);
          }
        }
      }
    }
  };
  scan(join(root, dir));
}
check('zero emojis na UI', emojiFound.length === 0);
if (emojiFound.length) console.log(emojiFound.join('\n'));

if (failures) {
  console.error(`\n${failures} verificação(ões) falharam.`);
  process.exit(1);
}
console.log('\nSmoke ok.');
