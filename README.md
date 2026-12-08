# cagrufsc

Simulador e combinador de grades horárias para a UFSC, escrito do zero (clean-room) com foco em baixa latência (Web Worker + bitmask de 84 bits) e zero sobrecarga nos servidores da universidade.

> **Aviso de independência:** o `cagrufsc` é independente, sem vínculo com a UFSC, e **não efetiva matrícula oficial**.

## Estrutura do Repositório

- `src/` — Aplicação web estática (**Astro 5 + Svelte 5 + Web Worker**):
  - `src/lib/schedule.ts` — Modelo de 84 blocos semanais em bitmask (`3 × 28 bits`) e parser de horários `D.HHMM-Q`.
  - `src/lib/search.ts` — Índice de busca instantânea sem acentos.
  - `src/lib/solver.ts` — Combinador livre de conflitos + prévia visual de conflitos mínimos.
  - `src/lib/prerequisites.ts` — Avaliador booleano de pré-requisitos (`eh`, `ou`, parênteses, equivalências e `Pré CH`).
  - `src/components/` — Interface de grade (`ScheduleGrid.svelte`, `SimulatorApp.svelte`, `TurmaModal.svelte`, `CurriculumModal.svelte`, `AdSlot.astro`, `ConsentBar.astro`).
- `pipeline/` — Coletor isolado e offline para turmas (`collect.ts`) e currículos oficiais em PDF (`collect-curricula.ts`).
- `public/` — Snapshots JSON estáticos (`public/data/`), headers de cache/segurança (`_headers`) e `ads.txt`.
- `tests/` — Suíte automatizada Vitest com fixtures reais do CAGR.
- `scripts/` — Benchmarks de escala (`benchmark.ts`) e auditoria headless Chrome (`audit-chrome.mjs`).

## Comandos Principais

```bash
pnpm install --dangerously-allow-all-builds
pnpm dev                 # Servidor local de desenvolvimento
pnpm test                # Testes automatizados (Vitest)
pnpm typecheck           # Checagem Astro + TypeScript
pnpm build               # Build estático em dist/
pnpm preview             # Pré-visualização local do build
pnpm bench               # Benchmark em escala (1.500 disciplinas / 5.505 turmas)
pnpm collect --semester 20271 --campus FLO,JOI,CBS,ARA,BLN
pnpm collect:curricula   # Requer pdftotext (poppler-utils)
```

Site publicado em **https://ramoslucas-lr.github.io/cagrufsc/** via GitHub Pages. Consulte [DEPLOY.md](./DEPLOY.md) para detalhes do deploy.

## Licença

O código-fonte é público sob a [PolyForm Noncommercial 1.0.0](./LICENSE): você pode ler, estudar, executar, modificar e usar para fins pessoais, educacionais e outros **não comerciais**. **Uso comercial** (por exemplo, publicar uma cópia ou derivado com anúncios ou venda) **não é permitido** sem autorização do autor. Esta não é uma licença "open source" no sentido da OSI.

Contribuições (pull requests) são bem-vindas e são licenciadas sob os mesmos termos.

## Independência e origem

- O `cagrufsc` é uma ferramenta independente, sem vínculo com a UFSC, e não efetiva matrícula.
- Todo o código foi escrito do zero (clean-room). Nenhum código, schema ou ativo visual de outros simuladores de grade foi copiado ou reaproveitado.
- Os dados de turmas e currículos são coletados de páginas públicas do CAGR/UFSC e distribuídos como snapshots estáticos.
