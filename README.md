# simulufsc

Simulador e combinador de grades horárias para a **UFSC**, construído do zero (*clean-room*) com foco em baixa latência (Web Worker + bitmask de 84 bits), interface responsiva e **zero sobrecarga** nos servidores da universidade.

Acesse em produção: **[simulufsc.site](https://simulufsc.site/)**

> **Aviso de independência:** o `simulufsc` é um projeto independente, sem vínculo institucional com a UFSC, e **não efetiva matrícula oficial**.

## Funcionalidades

- **Combinação rápida de grades:** calcula combinações livres de conflito em um *Web Worker* dedicado usando máscaras binárias de 84 bits (`3 × 28 bits`), além de exibir prévia visual de conflitos mínimos.
- **Busca instantânea:** índice local sem sensibilidade a acentos para encontrar disciplinas por código ou nome.
- **Currículos e pré-requisitos:** importação de currículos oficiais e avaliador booleano de pré-requisitos (`eh`, `ou`, parênteses, equivalências e `Pré CH`).
- **Exportação para calendário (`.ics`):** gera arquivo compatível com Google Calendar, Apple Calendar e Outlook com as datas do calendário acadêmico da UFSC.
- **100% estático e offline-friendly para a UFSC:** os dados de turmas e currículos são coletados periodicamente em pipeline isolado e servidos como JSONs estáticos.

## Stack

- **Frontend:** [Astro 5](https://astro.build/) + [Svelte 5](https://svelte.dev/) + TypeScript
- **Testes e qualidade:** Vitest, `astro check` e `tsc`
- **Pipeline de coleta:** `tsx` + `pdftotext` (`poppler-utils`) para currículos em PDF

## Estrutura do Repositório

- `src/` — Aplicação web estática:
  - `src/lib/schedule.ts` — Modelo de 84 blocos semanais em bitmask (`3 × 28 bits`) e parser de horários `D.HHMM-Q`.
  - `src/lib/search.ts` — Índice de busca instantânea sem acentos.
  - `src/lib/solver.ts` — Combinador livre de conflitos e prévia visual de conflitos mínimos.
  - `src/lib/prerequisites.ts` — Avaliador booleano de pré-requisitos (`eh`, `ou`, parênteses, equivalências e `Pré CH`).
  - `src/lib/calendar-export.ts` — Geração de eventos recorrentes `.ics` com base no calendário acadêmico da UFSC.
  - `src/components/` — Interface da grade e modais (`SimulatorApp.svelte`, `ScheduleGrid.svelte`, `TurmaModal.svelte`, `CurriculumModal.svelte`, `CalendarExportModal.svelte`, `AdSlot.astro`, `ConsentBar.astro`, `PixDonate.astro`).
  - `src/pages/` — Páginas estáticas (`/`, `/sobre`, `/termos`, `/privacidade`, `/404`).
- `pipeline/` — Coletor isolado e offline para turmas (`collect.ts`) e currículos oficiais em PDF (`collect-curricula.ts`).
- `public/` — Snapshots JSON estáticos (`public/data/`), headers de cache/segurança (`_headers`) e `ads.txt`.
- `tests/` — Suíte automatizada Vitest com fixtures reais do CAGR.
- `scripts/` — Benchmarks de escala (`benchmark.ts`) e auditoria headless Chrome (`audit-chrome.mjs`).

## Desenvolvimento Local

Pré-requisitos: **Node.js 22+** e **pnpm** (e `poppler-utils` caso vá rodar a coleta de currículos em PDF).

```bash
pnpm install --dangerously-allow-all-builds
pnpm dev                 # Servidor local de desenvolvimento
```

Outros comandos úteis:

```bash
pnpm test                # Testes automatizados (Vitest)
pnpm typecheck           # Checagem Astro + TypeScript
pnpm build               # Build estático em dist/
pnpm preview             # Pré-visualização local do build
pnpm bench               # Benchmark em escala (1.500 disciplinas / 5.505 turmas)
pnpm collect --semester 20271 --campus FLO,JOI,CBS,ARA,BLN
pnpm collect:curricula   # Requer pdftotext (poppler-utils)
```

## Deploy

O site é publicado em **[simulufsc.site](https://simulufsc.site/)** via GitHub Pages. Consulte [DEPLOY.md](./DEPLOY.md) para detalhes da infraestrutura e workflow.

## Licença

O código-fonte é público sob a [PolyForm Noncommercial 1.0.0](./LICENSE): você pode ler, estudar, executar, modificar e usar para fins pessoais, educacionais e outros **não comerciais**. **Uso comercial** (por exemplo, publicar uma cópia ou derivado com anúncios ou venda) **não é permitido** sem autorização do autor. Esta não é uma licença "open source" no sentido da OSI.

Contribuições (*pull requests*) são bem-vindas e são licenciadas sob os mesmos termos.

## Independência e Origem

- O `simulufsc` é uma ferramenta independente, sem vínculo com a UFSC, e não efetiva matrícula.
- Todo o código foi escrito do zero (*clean-room*). Nenhum código, schema ou ativo visual de outros simuladores de grade foi copiado ou reaproveitado.
- Os dados de turmas e currículos são coletados de páginas públicas do CAGR/UFSC e distribuídos como snapshots estáticos.
