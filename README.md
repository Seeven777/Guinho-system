# Guinho System

Gestão da oficina **Guinho Moto Peças** (Francisco Morato – SP): motos na
oficina, orçamento item a item com aprovação do cliente pelo link/QR daquela
OS, estoque curto, caixa do dia, fidelidade interna (10 serviços = troca de
óleo) e avisos úteis.

Visual escuro, cartões grandes e PWA instalável, pensado para celular na
correria. Seleções comuns usam **pesquisa compacta** com recentes/frequentes:
modelo, cliente, queixa, prazo, serviço/peça, estoque, filtros, tipo, origem,
aprovação, forma de pagamento, catálogo e perfil. Tocar num campo já
preenchido reabre as alternativas (a atual aparece marcada) para trocar sem
apagar tudo; texto livre, limpar e “não sei/sem prazo” existem onde fazem
sentido. Prazo é **data e hora reais** (`America/Sao_Paulo`): atalhos
hoje/amanhã/em 2 dias/próxima semana, seletor nativo de data e hora ou sem
prazo definido; atraso e avisos usam o horário exato. Ações primárias
continuam em 1 toque: avançar status, aprovar/recusar e receber saldo no Pix.

## Stack

- Next.js 16 / React 19 / TypeScript
- Neon Auth (`@neondatabase/auth`, e-mail/senha com verificação por código OTP)
- Neon Postgres (`@neondatabase/serverless`)
- lucide-react e `qrcode` (QR gerado localmente)

## Rodando local

Pré-requisitos: Node 22+ e um projeto Neon com **Neon Auth habilitado**
(e-mail/senha, verificação de e-mail obrigatória via OTP).

```bash
npm install
cp .env.example .env.local   # preencha com os valores reais (nunca commitar)
psql "$DATABASE_URL" -f neon/001_init.sql
npm run dev
```

A migration `neon/001_init.sql` é idempotente, já inclui o link público por OS
e pré-configura apenas dados públicos da oficina: nome, endereço
(R. Djalma Rodrigues dos Santos, Francisco Morato – SP, CEP 07957-080),
horário (seg–sáb 09:00–19:00, dom 09:00–12:00), link do Maps e atalhos de
serviços **sem preço**. WhatsApp, Pix e preços são preenchidos em Ajustes —
nada é inventado.

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DATABASE_URL` | sim | Connection string do Neon Postgres |
| `DATABASE_NEON_AUTH_BASE_URL` | sim | Base URL do Neon Auth (aceita também `NEON_AUTH_BASE_URL`) |
| `NEON_AUTH_COOKIE_SECRET` | sim | Segredo dos cookies de sessão (`openssl rand -base64 48`) |
| `ADMIN_EMAILS` | recomendada | E-mails que podem fazer o primeiro acesso como admin, separados por vírgula |
| `NEXT_PUBLIC_APP_URL` | recomendada | URL pública para links de convite/cliente; sem ela, usa a origem da requisição |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | p/ avisos | Web Push do cliente; gerar com `npx web-push generate-vapid-keys`, só em env da Vercel, nunca no repo |

> **Neon Auth:** a origem pública exata (ex.: `https://guinho-system.vercel.app`, sem barra no fim) precisa estar cadastrada como trusted domain na branch do Neon Auth. Sem isso, cadastro/login retornam `Invalid origin`. Preview só deve ser liberado com a URL exata do preview, nunca com curinga amplo.

Veja `.env.example`. Segredos reais ficam só no `.env.local` / painel da Vercel.

## Primeiro acesso (admin)

1. Abra `/login` → **Primeiro acesso (admin)**.
2. Use um e-mail listado em `ADMIN_EMAILS`, crie **sua própria senha**
   (mín. 10 caracteres).
3. Digite o código de verificação enviado ao e-mail.
4. Ao entrar, o servidor cria seu perfil `admin`. Qualquer outro e-mail que
   se cadastrar **não acessa nada** até receber convite.

## Convidar o Guinho (e a equipe)

1. Logado como admin: menu ☰ → **Ajustes** → **Acessos da equipe**.
2. Informe nome, e-mail e perfil → **Gerar convite** → copie o link
   (aparece uma única vez, vale 7 dias).
3. A pessoa abre o link, cria a própria senha e confirma o código do e-mail.
4. Convites podem ser revogados e acessos desativados na mesma tela.

Esqueceu a senha: `/login` → **Esqueci minha senha**.

## Cliente acompanhando a moto (link e QR por OS)

O link público é **de uma OS/veículo**, não do cliente. Ao criar a OS, ela
nasce com token próprio (longo e aleatório; o banco guarda **só o hash**) e o
painel abre o **QR Code em tela cheia**. O **mesmo link** `/c/<token>` vai na
mensagem pronta do WhatsApp.

Quem abre vê **só o processo daquela moto**: status e próximo passo,
orçamento daquela OS para aprovar/recusar, Pix quando há saldo naquela OS,
prazo/retirada e contato/endereço da oficina. Não há lista, busca por código
genérico, outras OS, caixa, estoque, ajustes ou fidelidade nessa tela.
Trocar IDs na requisição não muda o escopo: o servidor resolve a OS pelo
token e toda leitura/mutação pública é filtrada por ela.

A identidade persistente do cliente (`customers`, reutilizada pelo WhatsApp)
existe **só internamente**, para carimbos entre OS. Ela não é porta pública.

Como o link puro não fica no servidor, ele fica no aparelho da oficina
(localStorage, por OS). Em outro aparelho, gere um novo link/QR na tela da OS;
o anterior **daquela OS** para de funcionar. Também dá para revogar o link.

### Avisos no celular do cliente (Web Push, sem login)

Na tela da moto, o cliente pode tocar em **Ativar notificações** (a permissão
só é pedida depois desse toque). A assinatura fica vinculada **somente àquela
OS**: token inválido/revogado não assina, rotacionar/revogar o link apaga as
assinaturas antigas, entregar/excluir a OS encerra, e endpoint expirado
(404/410) é limpo no envio. Eventos sem spam, com dedupe por
assinatura+evento e tag por OS: orçamento aguardando aprovação, aguardando
peça comprada pelo cliente, moto em serviço e moto pronta. O conteúdo é
mínimo (oficina, moto/placa já visíveis e próximo passo; sem telefone, Pix ou
valor) e o toque abre o link exato daquela moto, guardado só no aparelho do
cliente. Falha de push nunca bloqueia salvar status/orçamento.

Limite de aparelho: no **iPhone/iPad**, Web Push exige adicionar o site à
**Tela de Início** (Compartilhar → Adicionar à Tela de Início → abrir o ícone
→ Ativar notificações) em iOS/iPadOS compatível; em aba do Safari a tela
mostra esse passo sem fingir que ativou. No Android/Chrome compatível, ativa
direto. Negar a permissão não bloqueia o acompanhamento pelo link.

## Migrations em banco que já existia

Aplique em ordem, todas idempotentes:

1. `neon/001_init.sql` — schema atual completo.
2. `neon/002_customer_identity.sql` — identidade interna do cliente e
   backfill de OS/fidelidade, sem fundir clientes só pelo nome.
3. `neon/003_order_scoped_client_link.sql` — token público por OS e
   `vehicle_unspecified` (“não sei o modelo ainda”).
4. Migration `004` em `neon/` — remove tabelas/colunas legadas que não são
   mais usadas, sem tocar OS, itens, pagamentos, estoque ou carimbos.
5. `neon/005_hardening.sql` — um convite pendente por e-mail e consistência
   de convite aceito/revogado.
6. `neon/006_due_at.sql` — prazo real com data e hora (`due_at`), com
   backfill do prazo antigo só-data para 18:00 de São Paulo.
7. `neon/007_push_subscriptions.sql` — assinaturas e entregas de Web Push
   por OS, com dedupe por assinatura+evento.

OS existentes ganham link novo em “Gerar link/QR desta moto”; OS novas já
nascem com o link da própria OS.

## Deploy na Vercel

1. Importe o repositório na Vercel (framework Next.js).
2. Configure as variáveis acima. A integração Neon + Vercel cria
   `DATABASE_URL` e `DATABASE_NEON_AUTH_BASE_URL`; `NEON_AUTH_COOKIE_SECRET`
   e `ADMIN_EMAILS` são manuais.
3. Aplique as migrations na branch de produção do Neon, em ordem.
4. No Neon Auth, confira e-mail/senha, verificação obrigatória por OTP e
   envio de e-mail ativo.
5. Deploy e faça o primeiro acesso do admin.

## Segurança (resumo)

- Painel e mutações exigem sessão do Neon Auth **e** `app_profile` ativo.
- Convites: token aleatório guardado só como hash, 7 dias, uso único.
- Token `/c/<token>` é **por OS**: só hash no banco, rate-limit, erro
  genérico e resposta mínima.
- Dinheiro sempre em centavos; datas em `America/Sao_Paulo`.
- Ajustes, convites, exemplos, exportação, catálogo e exclusões: só admin.
- Item de orçamento já decidido pelo cliente pode ser corrigido por ele no
  link até a moto ficar pronta; decisão da oficina não muda pelo link.
- Push: assinatura só da OS do token, endpoint só de serviço conhecido,
  rate-limit e conteúdo mínimo.
- Ações relevantes vão para `audit_logs`.

## Testes e smoke

```bash
npm test            # lógica pura, busca, validações, link por OS e remoção legada
npm run test:smoke  # estrutura/schema/sem segredos — não precisa de env real
npm run typecheck
npm run lint
npm run build       # com env dummy; em runtime exige env real
```

## Estrutura

```text
app/            rotas (painel, login, convite, cliente, api/)
components/     painel, OS, estoque/caixa, ajustes, busca e UI compartilhada
lib/            lógica pura (testada), acesso, banco, dados do servidor
neon/           migrations SQL idempotentes
tests/ scripts/ testes unitários e smoke
```
