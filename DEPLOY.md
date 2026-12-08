# Guia de Hospedagem Custo Zero (Código Fechado) — `cagrufsc`

## Por que Cloudflare Pages (US$ 0/mês)

Como o `cagrufsc` gera **100% de arquivos estáticos** (`dist/`), não há custo de servidor nem banco de dados. Comparativo entre opções gratuitas para **repositório privado + uso comercial com Google AdSense**:

| Plataforma (Plano Gratuito) | Repositório Privado? | Permite Anúncios / Uso Comercial? | Tráfego / Banda Mensal | Observação |
| :--- | :--- | :--- | :--- | :--- |
| **Cloudflare Pages Free** | ✅ Sim | ✅ **Sim** | **Ilimitado** (assets estáticos) | Melhor opção: zero risco de conta suspensa por anúncios ou pico de tráfego na matrícula. |
| Netlify Free | ✅ Sim | ✅ Sim | ~100 GB (baseado em créditos) | Suspende o site até o fim do mês se estourar a cota de créditos. |
| Vercel Hobby | ✅ Sim | ❌ **Proibido** (exige Pro US$ 20/mês) | 100 GB | Termos proíbem monetização/anúncios no plano gratuito. |
| GitHub Pages Free | ❌ Exige repo público (ou plano pago) | — | 100 GB (soft) | Expõe o código-fonte no plano gratuito. |

---

## Passo a passo para publicar em 5 minutos

### 1. Subir em repositório privado no GitHub
Crie um repositório privado no GitHub (ex.: `seu-usuario/cagrufsc`) e faça push desta pasta.

### 2. Criar projeto no Cloudflare Pages
1. Acesse o painel da **Cloudflare → Workers & Pages → Create → Pages**.
2. Conecte seu repositório privado do GitHub (ou crie o projeto `cagrufsc` para receber deploy via GitHub Actions).
3. Configuração de build:
   - **Build command:** `pnpm build`
   - **Build output directory:** `dist`
4. Em **Settings → Environment variables**, adicione (opcional, quando ativar AdSense):
   - `PUBLIC_ADSENSE_CLIENT` (`ca-pub-...`)
   - `PUBLIC_ADSENSE_SLOT_BANNER`
   - `PUBLIC_ADSENSE_SLOT_RECTANGLE`

### 3. Automação de coleta + deploy (`.github/workflows/sync-and-deploy.yml`)
O workflow já incluído atualiza os horários do CAGR automaticamente 2x/dia e publica `dist/` na Cloudflare Pages sem expor seu código-fonte. Basta cadastrar nos **Secrets** do repositório privado no GitHub:
- `CLOUDFLARE_API_TOKEN` (permissão *Cloudflare Pages: Edit*)
- `CLOUDFLARE_ACCOUNT_ID`
- (Opcional) `PUBLIC_ADSENSE_CLIENT`, `PUBLIC_ADSENSE_SLOT_BANNER`, `PUBLIC_ADSENSE_SLOT_RECTANGLE`

### 4. Domínio e AdSense
- Aponte um domínio `.com.br` (Registro.br, ~R$ 40/ano) ou use o subdomínio gratuito `cagrufsc.pages.dev`.
- Antes de solicitar revisão no Google AdSense, atualize `public/ads.txt` com seu `pub-*`.
