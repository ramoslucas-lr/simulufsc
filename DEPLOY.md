# Deploy no GitHub Pages — `simulufsc`

O site é 100% estático (`dist/`), publicado em **https://simulufsc.site/** pelo workflow [`.github/workflows/sync-and-deploy.yml`](./.github/workflows/sync-and-deploy.yml).

## Como funciona

1. **Push na `main`**, agendamento (2x/dia) ou execução manual (`workflow_dispatch`) dispara o workflow.
2. O workflow instala dependências, roda testes e typecheck, e gera o build com `pnpm build`.
3. `dist/` é enviado como artifact e publicado pelo `actions/deploy-pages`.

Como usa domínio próprio na raiz (`simulufsc.site`), o build usa por padrão `BASE_PATH=/` e `SITE_URL=https://simulufsc.site`. Localmente ou em deploy em subcaminho você pode sobrescrever:

```bash
BASE_PATH=/subcaminho SITE_URL=https://exemplo.com pnpm build
```

## Configuração única no GitHub

1. **Settings → Pages → Build and deployment → Source:** `GitHub Actions`
   (não use "Deploy from a branch"; o build Jekyll quebra com arquivos `.astro`).
2. **Settings → Actions → General → Workflow permissions:** permita leitura/escrita (o deploy usa `pages: write` + `id-token: write`, já declarados no workflow).
3. Opcional (AdSense): cadastre os secrets `PUBLIC_ADSENSE_CLIENT`, `PUBLIC_ADSENSE_SLOT_BANNER` e `PUBLIC_ADSENSE_SLOT_RECTANGLE`.
4. Apoio via Pix: já configurado no botão do rodapé (chave aleatória e QR em `public/pix-qr.png`), sem variáveis necessárias.

## Domínio próprio (`simulufsc.site` na Hostinger)

1. Na Hostinger (**DNS / Nameservers** de `simulufsc.site`), remova registros `A` / `AAAA` / estacionamento antigos de `@` e crie os 4 registros `A` do GitHub Pages apontando para `@`:
   - `185.199.108.153`
   - `185.199.109.153`
   - `185.199.110.153`
   - `185.199.111.153`
2. Opcional para `www`: crie um `CNAME` `www` → `ramoslucas-lr.github.io` (ou seu usuário `.github.io`).
3. Em **Settings → Pages → Custom domain** defina `simulufsc.site` e ative **Enforce HTTPS**.
4. Em **Settings → Secrets and variables → Actions → Variables**, defina `BASE_PATH=/` e `SITE_URL=https://simulufsc.site`.

## Plano gratuito e uso comercial

O repositório é público e o GitHub Pages Free serve o site com 100 GB/mês (soft limit) — suficiente para o volume do `simulufsc`. O código-fonte publicado está sob a [PolyForm Noncommercial](./LICENSE), que proíbe cópias comerciais, então expor o código não libera terceiros a monetizar o projeto.
