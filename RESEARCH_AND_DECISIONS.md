# RESEARCH_AND_DECISIONS — `simulufsc`

> **Projeto:** `simulufsc` — Simulador e Combinador de Grades Horárias para a UFSC (Clean-Room, Proprietário)
> **Data da Pesquisa:** 07/12/2026
> **Aviso:** Ferramenta independente, sem vínculo com a UFSC nem com projetos anteriores. Não efetiva matrícula oficial.

---

## Eixo 1 — Inspeção Real dos Dados da UFSC (CAGR)

### 1.1 Endpoint, Tecnologia e Protocolo Observados
Inspeção direta via HTTP (`curl` e `urllib`) no endpoint público:
- **URL:** `https://cagr.sistemas.ufsc.br/modules/comunidade/cadastroTurmas/index.xhtml`
- **Stack do servidor:** JSF 1.2 + RichFaces `3.3.3.Final` (`x-powered-by: JSF/1.2`, submissões AJAX via `A4J.AJAX.Submit` retornando `Content-Type: text/xml;charset=UTF-8`).
- **Controle de sessão e estado:**
  - Cookies obrigatórios: `JSESSIONID` (`HttpOnly; Secure`) e `INGRESSCOOKIE` (`HttpOnly`).
  - Hidden input obrigatório: `javax.faces.ViewState` (valor observado: `j_id1`) dentro do `<form id="formBusca">`.
  - Disparo de busca: `POST` no `action` do `formBusca` incluindo `AJAXREQUEST=_viewRoot`, `formBusca=formBusca`, `formBusca:j_id119=formBusca:j_id119`, `isoladas=""`, `AJAX:EVENTS_COUNT=1` e os selects/inputs do formulário.
  - Paginação: `formBusca:dataScroller1` (50 linhas por página). A paginação envia `formBusca:dataScroller1=<N>` e `ajaxSingle=formBusca:dataScroller1` mantendo o mesmo `ViewState` e cookies.

### 1.2 Campos de Filtro, Campi e Semestres Reais
Inspeção do `<select>` real no HTML retornado em `index.xhtml`:
- **Semestres (`formBusca:selectSemestre`, 104 opções):** padrão selecionado `20271`, seguido de `20264`, `20263`, `20262`, `20261`, etc. Há um artefato numérico no topo (`26261`) que deve ser descartado por validação de regex (`^20\d\d[1234]$`).
- **Campi (`formBusca:selectCampus`, 6 opções):**
  - `0`: `UFSC/EaD`
  - `1`: `UFSC/FLO` (padrão selecionado)
  - `2`: `UFSC/JOI`
  - `3`: `UFSC/CBS`
  - `4`: `UFSC/ARA`
  - `5`: `UFSC/BLN`
- **Descoberta crítica sobre `campus=0` (`UFSC/EaD`):** Em teste real no servidor, `selectCampus=0` retornou **7.042** registros em `20262` (e **6.899** em `20271`), enquanto a soma de `1..5` foi:
  - `20262`: FLO `5.471` + JOI `420` + CBS `340` + ARA `294` + BLN `311` = `6.836` presencial/campi.
  - `20271`: FLO `5.459` + JOI `433` + CBS `305` + ARA `290` + BLN `310` = `6.797` presencial/campi.
  - A primeira página de `campus=0` retornou turmas presenciais de Curitibanos (`ABF5051`, `CBS-CC1101`). Logo, o backend do CAGR trata `selectCampus=0` como **"todos/sem filtro de campus"** (incluindo EaD). Para isolar turmas exclusivamente EaD na coleta completa, a derivação correta é: `EaD = conjunto(campus=0) \ União(campus=1..5)` (ou filtragem por departamento/curso EaD).
- **Departamentos (`formBusca:selectDepartamento`):** 95 opções (ex.: `INE`, `MTM`, `FSC`, `EEL`, `ACL`, etc.).
- **Horários selecionáveis (`formBusca:selectHorarioSemana`):** 14 horários oficiais em ponto de grade: `0730`, `0820`, `0910`, `1010`, `1100`, `1330`, `1420`, `1510`, `1620`, `1710`, `1830`, `1920`, `2020`, `2110`.
- **Dias da semana (`formBusca:selectDiaSemana`):** 6 dias letivos: `2` (Segunda) a `7` (Sábado).

### 1.3 Estrutura Real da Tabela (`formBusca:dataTable`, 14 Colunas)
Colunas extraídas diretamente do `<thead>` / `<tbody>`:
1. `#` (índice sequencial da página)
2. `Ementa` (link modal `ementaDisciplina.xhtml?codigoDisciplina=...`)
3. `Currículo` (link PDF `/relatorios/curriculoCurso?curso=...`)
4. `Disciplina` (código: `ACL5134`, `INE5108`, etc.)
5. `Turma` (código alfanumérico: `08102A`, `01208B`, `03201`)
6. `Nome da Disciplina` (multi-linha via `<br />`: nome da disciplina, tag opcional `[Cancelada]`, público-alvo opcional `*ENGENHARIA CIVIL`, `*AGRONOMIA [Campus Curitibanos]`)
7. `Horas Aula` (inteiro, ex.: `54`, `72`, `198`)
8. `Vagas Ofertadas` (inteiro)
9. `Vagas Ocupadas` (inteiro)
10. `Alunos Especiais` (inteiro)
11. `Saldo Vagas` (inteiro ou string literal `"LOTADA"`)
12. `Pedidos sem vaga` (vazio ou inteiro, ex.: `6`, `9`)
13. `Horários` (0..N linhas `<br />`-separadas no formato `<D>.<HHMM>-<Q> / <SALA>`, ex.: `3.0820-2 / CED-LBPREV`, `4.1620-3 / CTC-CTC101`, `4.1620-3 / AUX-ALOCAR`, ou vazio para TCC/Estágio)
14. `Professor` (0..N linhas `<br />`-separadas com `<a href="http://lattes.cnpq.br/...">Nome</a>` ou texto puro `Professor A Contratar`)

### 1.4 Grade Horária Discreta (84 Slots) e Conflitos Cross-Turno
- **Universo discreto:** `6 dias (2..7) × 14 horários = 84 slots semanais`.
- **Expansão de duração (`-Q`):** um encontro `4.1620-3` inicia no slot índice `8` (`16:20`) e ocupa **3 slots consecutivos**: `8` (`16:20`), `9` (`17:10`) e `10` (`18:30`), cruzando a fronteira vespertino/noturno. O parser expande cada encontro para todos os índices `[startIdx .. startIdx + duration - 1]`.

### 1.5 Estratégia de Coleta e Cache (Zero Carga por Usuário Final)
- **Pipeline isolado offline/agendado (`pipeline/collect.ts`):** executa fora da aplicação web (CLI / GitHub Actions cron: 2–4×/dia durante matrícula e ajuste; 1×/dia fora do período).
- **Política de cortesia com os servidores da UFSC:**
  - 1 sessão sequencial por execução (sem concorrência paralela contra o CAGR).
  - Delay mínimo de `400 ms` + jitter aleatório entre requisições, backoff exponencial em erros 5xx/rede.
  - Validação estrita de schema e sanidade antes de sobrescrever arquivos publicados (escrita atômica via `.tmp` + rename).
  - Publicação de JSON estático particionado por `(semestre, campus)` + `manifest.json` em CDN/edge com `Cache-Control` adequado. **Nenhuma requisição de usuário final jamais atinge o CAGR.**

---

## Eixo 2 — Pesquisa de Stack Web Moderna e Performance

### 2.1 Comparativo Técnico (js-framework-benchmark e Bundle Sizes 2025/2026)
| Opção | Arquitetura | Runtime Base (gzip) | Payload Típico | VDOM? | Adequação ao `simulufsc` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Astro 5 + Svelte 5 (Runes)** | SSG 0 KB JS + Island reativa fina | ~2–4 KB (Svelte 5) | ~8–12 KB | Não | **Ótima:** 0 KB JS nas páginas editoriais/anúncio; UI interativa compilada sem VDOM. |
| SolidJS (SPA ou Astro Island) | Signals finos + JSX | ~7–8 KB | ~10–14 KB | Não | Muito rápida, mas floor de runtime maior e ecossistema Astro/Svelte mais enxuto. |
| Preact (SPA) | VDOM leve | ~3 KB | ~13–15 KB | Sim | Menor que React, mas ainda paga diffing VDOM em grades densas. |
| React 19 / Next.js | VDOM + Compiler | ~40–50+ KB | ~45–140+ KB | Sim | Pesado demais para mobile de entrada; overhead desnecessário em ferramenta estática. |

### 2.2 Decisões de Arquitetura de Performance
- **Stack escolhida:** **Astro 5 (`output: 'static'`) + Svelte 5 (Runes) + Vite + TypeScript + CSS Nativo Moderno**.
- **Motor fora da thread principal (`Web Worker`):**
  - Toda indexação, busca instantânea multi-token (sem acentos, por código/nome/departamento/professor) e geração combinatória de grades rodam em `src/workers/scheduler.worker.ts`, mantendo a thread principal livre (alvo INP `< 50 ms`).
- **Representação de Bitmask 84-bit em JS:**
  - Cada horário semanal cabe em **3 inteiros SMI de 28 bits** (`type BitMask = [number, number, number]`), onde `slotGlobal = dayIdx * 14 + slotIdx` (`0..83`).
  - Checagem de conflito = **3 operações bitwise `&`** (`((a[0] & b[0]) | (a[1] & b[1]) | (a[2] & b[2])) !== 0`).
  - Agrupamento por equivalência de horário dentro de cada disciplina (turmas com exatamente o mesmo `BitMask` formam um único grupo combinatório, evitando explosão exponencial quando uma disciplina tem 10 turmas no mesmo horário) + ordenação **MRV (Minimum Remaining Values)** para poda imediata no backtracking.
- **Otimizações de DOM e Rendering (`modern-web-guidance`):**
  - `content-visibility: auto` + `contain-intrinsic-size` nos itens de lista de busca e colunas isoladas.
  - `contain: layout style paint` na grade semanal para isolar reflows.

---

## Eixo 3 — Referências de Design Minimalista

### 3.1 Referências Analisadas
1. **Estilo Tipográfico Internacional (Suíço — Josef Müller-Brockmann / Armin Hofmann):** ordem matemática por grid rígido, hierarquia puramente tipográfica (peso, tamanho, espaçamento), ausência de ornamentos.
2. **Linear (App UI):** alta densidade informacional com monocromia refinada, bordas hairline de `1px`, contraste controlado e indicadores funcionais compactos.
3. **Notion Calendar / Cal.com:** matriz temporal limpa de alta legibilidade, eixo horário tabular alinhado, blocos sem poluição visual.
4. **Dieter Rams / Braun:** *"Less, but better"* — todo pixel deve ter função prática.

### 3.2 Diretrizes Visuais Concretas (`simulufsc`)
- **Tipografia:** pilha nativa de sistema neo-grotesca (`system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`) + monoespaçada para códigos de disciplina, horários e contadores (`ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Menlo, monospace`), com `font-variant-numeric: tabular-nums` — **0 KB de payload de webfonts** e zero FOIT/CLS.
- **Geometria e Superfícies:** cantos retos/técnicos (`0px` nas células da grade, `2px` em controles), divisórias `1px solid`, zero sombras decorativas (`box-shadow: none` exceto foco/modais nativos).
- **Cor e Temas (Light & Dark automáticos + alternância manual):**
  - `<meta name="color-scheme" content="light dark">` + `:root { color-scheme: light dark; }` + `light-dark()` com fallback `@media (prefers-color-scheme: dark)`.
  - Superfície clara papel técnico (`#FAFAF9` / `#FFFFFF` / borda `#E2E2DE` / texto `#141413`), escura grafite neutro (`#0D0E10` / `#141619` / borda `#272A30` / texto `#ECEEF2`).
  - Acento funcional único: azul cobalto sóbrio (`#0F52BA` light / `#669DF6` dark).
  - Paleta de disciplinas: 8 tons contidos aplicados apenas como fundo sutil + barra lateral esquerda de `3px` sólida, garantindo contraste WCAG AA >= 4.5:1 no texto.
- **Layout Desktop & Mobile:**
  - Barra de controle superior única e compacta (`48px`), mantendo o simulador imediatamente utilizável *above the fold*.
  - Desktop (`>= 960px`): duas colunas — painel lateral fixo de `360px` (busca + disciplinas selecionadas) + matriz semanal `1fr`.
  - Mobile (`< 960px`): navegação direta por abas (`Grade`, `Buscar`, `Matérias`) sem modais bloqueantes, alvos táteis `>= 44px` em `@media (pointer: coarse)`.
- **Lista Explícita Anti-Clichês de IA:** proibido gradientes roxos/neon, glassmorphism (`backdrop-filter`), sombras difusas coloridas, cards flutuantes arredondados em excesso, hero sections de marketing antes da ferramenta, e emojis decorativos em botões/menus.

---

## Eixo 4 — Monetização, Conformidade e Páginas de Anúncio

### 4.1 Diagnóstico de Políticas (Google AdSense 2025/2026)
- Aplicações SPA/CSR puras frequentemente recebem reprovação por **"Google-served ads on screens without publisher-content"** (*Valuable Inventory: No content*), pois crawlers analisam o HTML inicial e ferramentas utilitárias isoladas não contam como conteúdo editorial.
- **Solução arquitetural adotada:**
  1. **HTML pré-renderizado via Astro SSG:** todas as rotas entregam HTML semântico completo já na primeira resposta, sem depender de JS para texto editorial.
  2. **Páginas dedicadas de alto valor utilitário e SEO estudantil (0 KB JS):**
     - `/guia-horarios` — Tabela oficial completa dos 14 horários e códigos do CAGR UFSC.
     - `/como-montar-grade` — Guia prático de matrícula, ajuste, pré-requisitos e estratégia sem janelas.
     - `/campi` — Visão geral e estatísticas reais por campus (FLO, JOI, CBS, ARA, BLN, EaD) geradas a partir do `manifest.json`.
     - `/sobre` — Transparência técnica, método de coleta educada e aviso de independência.
     - `/privacidade` e `/termos` — Conformidade legal (LGPD, cookies de terceiros, opt-out, ausência de vínculo UFSC).
  3. **Contexto editorial na home (`/`):** simulador funcional acima da dobra e, abaixo da dobra, um espaço reservado para banner + guia rápido da notação `D.HHMM-Q` e `<details>` FAQ colapsável.

### 4.2 Proteção de Performance (CLS = 0.000) e UX
- Todo slot de anúncio (`src/components/AdSlot.astro`) usa wrapper com **`id` único** e **`min-height` explícito** (`90px` desktop / `100px` mobile para banners; `250px` para retângulos editoriais) — prevenindo 100% de Layout Shift quando o criativo carrega.
- Scripts de anúncio carregam de forma assíncrona/deferida (`after-load`), **nunca** bloqueiam o simulador, e **nunca** são renderizados dentro de modais, estados vazios, telas de erro ou loaders.

### 4.3 LGPD e Roadmap de Redes no Brasil
- **Consentimento LGPD (ANPD / Google CMP):** barra compacta não-modal (`< 12%` da viewport) no rodapé até escolha explícita (`Aceitar anúncios` / `Apenas essenciais`), armazenada em `localStorage`, com `/ads.txt` pronto na raiz.
- **Mix de monetização no Brasil:**
  1. **Fase inicial:** Google AdSense (display em espaços reservados + páginas editoriais) + links contextuais de afiliados técnicos nas páginas de guia (opcional, sem intrusão no simulador).
  2. **Escala (`>= 10k–30k` sessões/mês):** migração ou teste A/B com **Ezoic Access** ou **Journey by Mediavine** aproveitando o tráfego recorrente dos períodos de matrícula UFSC.
