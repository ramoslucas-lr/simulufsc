# Deploy no GitHub Pages — `cagrufsc`

O site é 100% estático (`dist/`), publicado em **https://ramoslucas-lr.github.io/cagrufsc/** pelo workflow [`.github/workflows/sync-and-deploy.yml`](./.github/workflows/sync-and-deploy.yml).

## Como funciona

1. **Push na `main`**, agendamento (2x/dia) ou execução manual (`workflow_dispatch`) dispara o workflow.
2. O workflow instala dependências, roda testes e typecheck, e gera o build com `pnpm build`.
3. `dist/` é enviado como artifact e publicado pelo `actions/deploy-pages`.

Como é um *project site*, o build usa `BASE_PATH=/cagrufsc` e `SITE_URL=https://ramoslucas-lr.github.io` (derivados do repositório no workflow). Localmente o padrão já é esse; para servir na raiz use:

```bash
BASE_PATH=/ SITE_URL=https://exemplo.com pnpm build
```

## Configuração única no GitHub

1. **Settings → Pages → Build and deployment → Source:** `GitHub Actions`
   (não use "Deploy from a branch"; o build Jekyll quebra com arquivos `.astro`).
2. **Settings → Actions → General → Workflow permissions:** permita leitura/escrita (o deploy usa `pages: write` + `id-token: write`, já declarados no workflow).
3. Opcional (AdSense): cadastre os secrets `PUBLIC_ADSENSE_CLIENT`, `PUBLIC_ADSENSE_SLOT_BANNER` e `PUBLIC_ADSENSE_SLOT_RECTANGLE`.
4. Opcional (apoio): cadastre a variável `PUBLIC_BUYMEACOFFEE_URL` (Settings → Secrets and variables → Actions → Variables) com o link do Buy Me a Coffee, ex.: `https://buymeacoffee.com/seuusuario`. Sem ela, o botão não aparece.

## Domínio próprio (opcional)

Em **Settings → Pages → Custom domain** adicione o domínio (ex.: `cagrufsc.com.br`) e crie um arquivo `CNAME`. Nesse caso o build precisa ir para a raiz do domínio: ajuste o passo *Configure base path* do workflow para `BASE_PATH=/` e `SITE_URL=https://seudominio.com.br`.

## Plano gratuito e uso comercial

O repositório é público e o GitHub Pages Free serve o site com 100 GB/mês (soft limit) — suficiente para o volume do `cagrufsc`. O código-fonte publicado está sob a [PolyForm Noncommercial](./LICENSE), que proíbe cópias comerciais, então expor o código não libera terceiros a monetizar o projeto.
