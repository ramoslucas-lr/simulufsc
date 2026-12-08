<script lang="ts">
  import { tick } from 'svelte';
  import type {
    CourseCurriculum,
    CourseEligibility,
    CurriculumCourse,
    CurriculumIndexEntry,
  } from '@lib/prerequisites';
  import { normalizeText } from '@lib/search';

  interface Props {
    open: boolean;
    curriculaIndex: CurriculumIndexEntry[];
    selectedCourseId: string | null;
    curriculum: CourseCurriculum | null;
    loadingCurriculum: boolean;
    completedCodes: string[];
    eligibilityMap: Map<string, CourseEligibility>;
    offeredCodes: Set<string>;
    selectedInGradeCodes: Set<string>;
    onClose: () => void;
    onSelectCourse: (courseId: string | null) => void;
    onToggleCompleted: (code: string) => void;
    onSetPhaseCompleted: (codes: string[], completed: boolean) => void;
    onToggleInGrade: (code: string) => void;
  }

  let {
    open,
    curriculaIndex,
    selectedCourseId,
    curriculum,
    loadingCurriculum,
    completedCodes,
    eligibilityMap,
    offeredCodes,
    selectedInGradeCodes,
    onClose,
    onSelectCourse,
    onToggleCompleted,
    onSetPhaseCompleted,
    onToggleInGrade,
  }: Props = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let coursePickerEl: HTMLDivElement | undefined = $state();
  let courseSearchInputEl: HTMLInputElement | undefined = $state();
  let coursePickerOpen = $state(false);
  let courseSearch = $state('');
  let filterText = $state('');
  let filterTab = $state<'all' | 'available' | 'completed'>('all');
  let typeFilter = $state<'all' | 'Ob' | 'Op'>('all');

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      coursePickerOpen = false;
      courseSearch = '';
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      coursePickerOpen = false;
      dialogEl.close();
    }
  });

  const completedSet = $derived(new Set(completedCodes));

  function formatCurrCode(code: string): string {
    return code.length === 5 ? `${code.slice(0, 4)}/${code.slice(4)}` : code;
  }

  function formatCourseOption(item: CurriculumIndexEntry): string {
    const hasCampusInName = /\[[^\]]+\]/.test(item.courseName);
    const campusTag = !hasCampusInName && item.campus ? ` [${item.campus}]` : '';
    return `${item.courseName} — Curr. ${formatCurrCode(item.curriculumCode)}${campusTag} (${item.courseId})`;
  }

  const resolvedCourseEntry = $derived.by(() => {
    if (!selectedCourseId) return undefined;
    const baseCourseId = selectedCourseId.split('-')[0];
    return (
      curriculaIndex.find((item) => item.id === selectedCourseId) ??
      curriculaIndex.find((item) => item.courseId === selectedCourseId) ??
      curriculaIndex.find((item) => item.courseId === baseCourseId)
    );
  });

  const filteredCurricula = $derived.by(() => {
    const q = normalizeText(courseSearch);
    if (!q) return curriculaIndex;
    return curriculaIndex.filter((item) =>
      normalizeText(`${item.courseName} ${item.courseId} ${item.campus ?? ''}`).includes(q)
    );
  });

  const phases = $derived.by(() => {
    if (!curriculum) return [] as { phase: number; label: string; courses: CurriculumCourse[] }[];
    const q = normalizeText(filterText);
    const byPhase = new Map<number, CurriculumCourse[]>();

    for (const c of curriculum.courses) {
      const el = eligibilityMap.get(c.code);
      if (filterTab === 'available' && el?.status !== 'available') continue;
      if (filterTab === 'completed' && el?.status !== 'completed') continue;
      if (typeFilter === 'Ob' && c.type !== 'Ob') continue;
      if (typeFilter === 'Op' && c.type === 'Ob') continue;
      if (q) {
        const hay = normalizeText(`${c.code} ${c.name}`);
        if (!hay.includes(q)) continue;
      }
      const list = byPhase.get(c.phase) ?? [];
      list.push(c);
      byPhase.set(c.phase, list);
    }

    return Array.from(byPhase.entries())
      .sort(([a], [b]) => (a === 0 ? 999 : a) - (b === 0 ? 999 : b))
      .map(([phase, courses]) => ({
        phase,
        label: phase === 0 ? 'Optativas / Outras' : `Fase ${phase}`,
        courses,
      }));
  });

  const allFilteredCompleted = $derived.by(() => {
    if (!curriculum) return false;
    const q = normalizeText(filterText);
    const scoped = curriculum.courses.filter((c) => {
      if (typeFilter === 'Ob' && c.type !== 'Ob') return false;
      if (typeFilter === 'Op' && c.type === 'Ob') return false;
      if (q) {
        const hay = normalizeText(`${c.code} ${c.name}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return (
      scoped.length > 0 &&
      scoped.every((c) => eligibilityMap.get(c.code)?.status === 'completed')
    );
  });

  async function toggleCoursePicker() {
    coursePickerOpen = !coursePickerOpen;
    if (coursePickerOpen) {
      await tick();
      courseSearchInputEl?.focus();
    }
  }

  function handleDialogClick(e: MouseEvent) {
    if (e.target === dialogEl) {
      onClose();
      return;
    }
    if (coursePickerOpen && coursePickerEl && !coursePickerEl.contains(e.target as Node)) {
      coursePickerOpen = false;
    }
  }

  function handleDialogCancel(e: Event) {
    if (coursePickerOpen) {
      e.preventDefault();
      coursePickerOpen = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="curr-dialog"
  aria-labelledby="curr-dialog-title"
  onclose={onClose}
  oncancel={handleDialogCancel}
  onclick={handleDialogClick}
>
  <div class="curr-panel">
    <header class="curr-header">
      <div>
        <h2 id="curr-dialog-title">Meu curso e disciplinas concluídas</h2>
        <p class="curr-subtitle">
          Marque o que você já cursou para liberar automaticamente as matérias com pré-requisitos cumpridos.
        </p>
      </div>
      <button type="button" class="close-btn" onclick={onClose} aria-label="Fechar">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </header>

    <div class="curr-controls">
      <div class="course-picker" bind:this={coursePickerEl}>
        <span class="picker-label">Curso de graduação e currículo</span>
        <button
          type="button"
          class="course-combo-trigger"
          class:is-open={coursePickerOpen}
          aria-expanded={coursePickerOpen}
          aria-haspopup="listbox"
          onclick={toggleCoursePicker}
        >
          <span class="combo-trigger-text">
            {resolvedCourseEntry ? formatCourseOption(resolvedCourseEntry) : 'Selecionar curso da UFSC...'}
          </span>
          <span class="combo-caret" aria-hidden="true">▾</span>
        </button>

        {#if coursePickerOpen}
          <div class="course-combo-panel">
            <input
              bind:this={courseSearchInputEl}
              type="search"
              class="course-combo-search"
              placeholder="Filtrar curso por nome ou código..."
              bind:value={courseSearch}
            />
            <ul class="course-combo-list" role="listbox" aria-label="Lista de cursos da UFSC">
              {#if filteredCurricula.length === 0}
                <li class="course-combo-empty">Nenhum curso encontrado.</li>
              {:else}
                {#each filteredCurricula as item (item.id)}
                  {@const isSelected = resolvedCourseEntry?.id === item.id}
                  <li role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      class="course-combo-item"
                      class:is-selected={isSelected}
                      onclick={() => {
                        onSelectCourse(item.id);
                        coursePickerOpen = false;
                        courseSearch = '';
                      }}
                    >
                      {formatCourseOption(item)}
                    </button>
                  </li>
                {/each}
              {/if}
            </ul>
          </div>
        {/if}
      </div>

      {#if curriculum}
        <div class="curr-filter-row">
          <input
            type="search"
            class="curr-search"
            placeholder="Filtrar no currículo por código ou nome..."
            bind:value={filterText}
          />
          <div class="tab-pills" role="group" aria-label="Filtro de elegibilidade">
            <button
              type="button"
              class:is-active={filterTab === 'all'}
              onclick={() => (filterTab = 'all')}
            >
              Todas
            </button>
            <button
              type="button"
              class:is-active={filterTab === 'available'}
              onclick={() => (filterTab = 'available')}
            >
              Liberadas
            </button>
            <button
              type="button"
              class:is-active={filterTab === 'completed'}
              onclick={() => (filterTab = 'completed')}
            >
              Concluídas
            </button>
          </div>
          <div class="tab-pills" role="group" aria-label="Filtro obrigatório ou optativa">
            <button
              type="button"
              class:is-active={typeFilter === 'all'}
              onclick={() => (typeFilter = 'all')}
            >
              Obrig./Opt.
            </button>
            <button
              type="button"
              class:is-active={typeFilter === 'Ob'}
              onclick={() => (typeFilter = 'Ob')}
            >
              Obrigatórias
            </button>
            <button
              type="button"
              class:is-active={typeFilter === 'Op'}
              onclick={() => (typeFilter = 'Op')}
            >
              Optativas
            </button>
          </div>
        </div>
      {/if}
    </div>

    <div class="curr-body">
      {#if !selectedCourseId}
        <div class="curr-empty">
          Escolha seu curso acima. Seus dados ficam salvos apenas neste navegador.
        </div>
      {:else if loadingCurriculum}
        <div class="curr-empty">Carregando currículo oficial do curso…</div>
      {:else if !curriculum}
        <div class="curr-empty">Não foi possível carregar o currículo selecionado.</div>
      {:else if phases.length === 0}
        <div class="curr-empty">
          {filterTab === 'available' && allFilteredCompleted
            ? 'Todas as disciplinas deste filtro já estão concluídas.'
            : 'Nenhuma disciplina corresponde ao filtro atual.'}
        </div>
      {:else}
        {#each phases as group (group.phase)}
          {@const allDone = group.courses.every((c) => completedSet.has(c.code))}
          <section class="phase-block">
            <div class="phase-header">
              <h3>{group.label}</h3>
              <button
                type="button"
                class="phase-toggle"
                onclick={() =>
                  onSetPhaseCompleted(
                    group.courses.map((c) => c.code),
                    !allDone
                  )}
              >
                {allDone ? 'Desmarcar fase' : 'Marcar fase concluída'}
              </button>
            </div>

            <ul class="phase-list">
              {#each group.courses as course (course.code)}
                {@const el = eligibilityMap.get(course.code)}
                {@const isDone = completedSet.has(course.code)}
                {@const isEqDone = !isDone && el?.status === 'completed'}
                {@const isOffered = offeredCodes.has(course.code)}
                {@const inGrade = selectedInGradeCodes.has(course.code)}
                <li class="curr-row">
                  <label class="curr-check-wrap">
                    <input
                      type="checkbox"
                      checked={isDone}
                      onchange={() => onToggleCompleted(course.code)}
                    />
                    <span class="c-code tabular">{course.code}</span>
                    <span class="c-name">{course.name}</span>
                    <span class="c-hours tabular">{course.hours}h</span>
                  </label>

                  <div class="curr-row-right">
                    {#if isDone}
                      <span class="status-badge status-badge--ok">Concluída</span>
                    {:else if isEqDone}
                      <span class="status-badge status-badge--ok">Equivalente feita</span>
                    {:else if el?.status === 'available'}
                      <span class="status-badge status-badge--blue">Liberada</span>
                    {:else if el}
                      <span
                        class="status-badge status-badge--locked"
                        title={
                          el.missingPrereqCodes.length > 0
                            ? `Pré-requisitos pendentes: ${el.missingPrereqCodes.join(', ')}`
                            : `Carga horária mínima pendente: ${el.missingHours}h`
                        }
                      >
                        {#if el.missingPrereqCodes.length > 0}
                          {el.missingPrereqCodes.slice(0, 2).join(', ')}{el.missingPrereqCodes.length > 2 ? '…' : ''}
                        {:else}
                          {el.missingHours}h
                        {/if}
                      </span>
                    {/if}

                    {#if isOffered && el?.status !== 'completed'}
                      <button
                        type="button"
                        class="grade-btn"
                        class:is-added={inGrade}
                        aria-label={inGrade ? `Remover ${course.code} da grade` : `Adicionar ${course.code} à grade`}
                        title={inGrade ? 'Remover da grade' : 'Adicionar à grade'}
                        onclick={() => onToggleInGrade(course.code)}
                      >
                        {inGrade ? '✓' : '+'}
                      </button>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      {/if}
    </div>

    <footer class="curr-footer">
      {#if selectedCourseId}
        <button
          type="button"
          class="clear-course-btn"
          onclick={() => onSelectCourse(null)}
        >
          Remover curso salvo
        </button>
      {/if}
      <button type="button" class="done-btn" onclick={onClose}>Concluído</button>
    </footer>
  </div>
</dialog>

<style>
  .curr-dialog {
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    color: var(--text-main);
    box-shadow: var(--shadow-popover);
    inline-size: min(760px, calc(100dvw - 1.25rem));
    max-block-size: min(88dvh, 780px);
    margin: auto;
  }

  .curr-dialog::backdrop {
    background: rgb(0 0 0 / 0.35);
    backdrop-filter: blur(2px);
  }

  .curr-panel {
    display: flex;
    flex-direction: column;
    max-block-size: min(88dvh, 780px);
  }

  .curr-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.05rem 1.25rem 0.85rem;
    border-block-end: 1px solid var(--border);
  }

  .curr-header h2 {
    font-size: var(--text-lg);
  }

  .curr-subtitle {
    margin-block-start: 0.25rem;
    font-size: var(--text-sm);
    color: var(--text-muted);
  }

  .close-btn {
    display: inline-grid;
    place-items: center;
    inline-size: 32px;
    block-size: 32px;
    flex-shrink: 0;
    background: var(--bg-subtle);
    border: 0;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
  }

  .curr-controls {
    position: relative;
    z-index: 10;
    padding: 0.85rem 1.25rem;
    background: var(--bg-page);
    border-block-end: 1px solid var(--border);
    display: grid;
    gap: 0.65rem;
  }

  .course-picker {
    position: relative;
    display: grid;
    gap: 0.25rem;
  }

  .picker-label {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-muted);
  }

  .course-combo-trigger {
    width: 100%;
    min-block-size: 38px;
    padding: 0.35rem 0.75rem;
    font-size: var(--text-base);
    font-weight: 500;
    background: var(--bg-surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    text-align: start;
  }

  .course-combo-trigger.is-open {
    border-color: var(--accent);
  }

  .combo-trigger-text {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .combo-caret {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
  }

  .course-combo-panel {
    position: absolute;
    inset-block-start: calc(100% + 4px);
    inset-inline: 0;
    z-index: 25;
    background: var(--bg-surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    padding: 0.45rem;
    display: grid;
    gap: 0.4rem;
  }

  .course-combo-search {
    width: 100%;
    block-size: 34px;
    padding: 0 0.65rem;
    font-size: var(--text-sm);
    background: var(--bg-page);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
  }

  .course-combo-list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-block-size: 240px;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .course-combo-item {
    width: 100%;
    padding: 0.42rem 0.6rem;
    border: 0;
    border-radius: 4px;
    background: transparent;
    text-align: start;
    font-size: var(--text-sm);
    color: var(--text-main);
  }

  .course-combo-item:hover {
    background: var(--bg-subtle);
  }

  .course-combo-item.is-selected {
    background: var(--accent-subtle);
    color: var(--accent);
    font-weight: 600;
  }

  .course-combo-empty {
    padding: 0.75rem;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-muted);
  }

  .curr-filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .curr-search {
    flex: 1 1 220px;
    min-block-size: 34px;
    padding: 0.3rem 0.75rem;
    font-size: var(--text-base);
    background: var(--bg-surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
  }

  .tab-pills {
    display: inline-flex;
    padding: 2px;
    border-radius: var(--radius-sm);
    background: var(--bg-subtle);
    border: 1px solid var(--border);
    gap: 2px;
  }

  .tab-pills button {
    padding: 0.25rem 0.65rem;
    font-size: var(--text-xs);
    font-weight: 500;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
  }

  .tab-pills button.is-active {
    background: var(--bg-surface);
    color: var(--text-main);
    font-weight: 600;
  }

  .curr-body {
    flex: 1 1 auto;
    min-block-size: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0.9rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .curr-empty {
    padding: 2rem 1rem;
    text-align: center;
    font-size: var(--text-base);
    color: var(--text-muted);
  }

  .phase-block {
    flex-shrink: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .phase-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.55rem 0.85rem;
    background: var(--bg-page);
    border-block-end: 1px solid var(--border);
  }

  .phase-header h3 {
    font-size: var(--text-sm);
  }

  .phase-toggle {
    padding: 0.2rem 0.6rem;
    font-size: var(--text-xs);
    font-weight: 600;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    color: var(--text-main);
  }

  .phase-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .curr-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5rem 0.85rem;
    border-block-end: 1px solid var(--border);
  }

  .curr-row:last-child {
    border-block-end: 0;
  }

  .curr-check-wrap {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-inline-size: 0;
    flex: 1 1 260px;
    cursor: pointer;
    font-size: var(--text-base);
  }

  .c-code {
    font-weight: 700;
    font-size: var(--text-xs);
    color: var(--accent);
    flex-shrink: 0;
  }

  .c-name {
    min-inline-size: 0;
    overflow-wrap: anywhere;
    line-height: 1.3;
  }

  .c-hours {
    font-size: var(--text-xs);
    color: var(--text-faint);
    flex-shrink: 0;
  }

  .curr-row-right {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-shrink: 0;
  }

  .status-badge {
    font-size: var(--text-xs);
    font-weight: 600;
    padding: 0.14rem 0.5rem;
    border-radius: var(--radius-pill);
  }

  .status-badge--ok {
    background: var(--ok-bg);
    color: var(--ok);
  }

  .status-badge--blue {
    background: var(--accent-subtle);
    color: var(--accent);
  }

  .status-badge--locked {
    background: var(--bg-subtle);
    color: var(--text-muted);
  }

  .grade-btn {
    inline-size: 26px;
    block-size: 26px;
    padding: 0;
    font-size: var(--text-sm);
    font-weight: 700;
    border: 0;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-main);
    display: grid;
    place-items: center;
  }

  .grade-btn.is-added {
    background: var(--accent);
    color: var(--accent-fg);
  }

  .curr-footer {
    padding: 0.8rem 1.25rem;
    border-block-start: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .clear-course-btn {
    padding: 0.35rem 0.75rem;
    font-size: var(--text-sm);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--danger);
  }

  .clear-course-btn:hover {
    background: var(--danger-bg);
  }

  .done-btn {
    margin-inline-start: auto;
    min-block-size: 36px;
    padding: 0.4rem 1.15rem;
    font-size: var(--text-base);
    font-weight: 600;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-fg);
  }
</style>
