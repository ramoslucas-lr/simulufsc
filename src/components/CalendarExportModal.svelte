<script lang="ts">
  import { untrack } from 'svelte';
  import {
    buildGoogleCalendarLinks,
    buildScheduleIcs,
    getDefaultAcademicTerm,
    GOOGLE_CALENDAR_IMPORT_URL,
  } from '@lib/calendar-export';
  import type { ScheduleCombination } from '@lib/solver';

  interface Props {
    open: boolean;
    semester: string;
    combination: ScheduleCombination | null;
    courseNames: Map<string, string>;
    onClose: () => void;
  }

  let { open, semester, combination, courseNames, onClose }: Props = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  const initialTerm = untrack(() => getDefaultAcademicTerm(semester));
  let startDate = $state(initialTerm.startDate);
  let endDate = $state(initialTerm.endDate);
  let sourceLabel = $state(initialTerm.sourceLabel);
  let downloadFeedback = $state('');

  $effect(() => {
    const term = getDefaultAcademicTerm(semester);
    startDate = term.startDate;
    endDate = term.endDate;
    sourceLabel = term.sourceLabel;
  });

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      downloadFeedback = '';
      dialogEl.showModal();
    } else if (!open && dialogEl.open) {
      dialogEl.close();
    }
  });

  const datesValid = $derived(
    Boolean(startDate && endDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && startDate <= endDate)
  );

  const googleLinks = $derived.by(() => {
    if (!combination || !datesValid) return [];
    return buildGoogleCalendarLinks({
      semester,
      groups: combination.groups,
      courseNames,
      startDate,
      endDate,
    });
  });

  function downloadIcs() {
    if (!combination || !datesValid) return;
    const ics = buildScheduleIcs({
      semester,
      groups: combination.groups,
      courseNames,
      startDate,
      endDate,
    });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `grade-simulufsc-${semester}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    downloadFeedback = 'Arquivo .ics baixado!';
    setTimeout(() => {
      downloadFeedback = '';
    }, 2600);
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === dialogEl) {
      onClose();
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="cal-export-dialog"
  aria-labelledby="cal-export-title"
  onclose={onClose}
  onclick={handleBackdropClick}
>
  <div class="cal-panel">
    <header class="cal-header">
      <div>
        <h2 id="cal-export-title">Exportar para Google Agenda</h2>
        <p class="cal-subtitle">
          Gera eventos recorrentes semanais das aulas para todo o período letivo.
        </p>
      </div>
      <button type="button" class="close-btn" onclick={onClose} aria-label="Fechar">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </header>

    <div class="cal-body">
      <div class="term-box">
        <div class="term-dates">
          <label class="date-field">
            <span>Início das aulas</span>
            <input type="date" bind:value={startDate} />
          </label>
          <label class="date-field">
            <span>Fim do período letivo</span>
            <input type="date" bind:value={endDate} />
          </label>
        </div>
        <p class="term-source">{sourceLabel}</p>
        {#if !datesValid}
          <p class="term-error">A data inicial deve ser menor ou igual à data final.</p>
        {/if}
      </div>

      <div class="primary-actions">
        <button
          type="button"
          class="gcal-download-btn"
          disabled={!combination || !datesValid}
          onclick={downloadIcs}
        >
          {downloadFeedback || 'Baixar .ics da grade completa'}
        </button>

        <a
          class="gcal-import-link"
          href={GOOGLE_CALENDAR_IMPORT_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir importação no Google Agenda ↗
        </a>
      </div>

      <p class="import-hint">
        No Google Agenda, acesse <strong>Configurações → Importar e exportar</strong> e selecione o arquivo <code>.ics</code> baixado para criar todas as matérias de uma só vez.
      </p>

      {#if googleLinks.length > 0}
        <details class="links-details">
          <summary>Ou adicionar aula por aula direto no Google Agenda ({googleLinks.length})</summary>
          <ul class="links-list">
            {#each googleLinks as item (item.key)}
              <li class="link-row">
                <div class="link-info">
                  <div class="link-title">
                    <strong class="tabular">{item.courseCode}</strong>
                    <span>{item.courseName} (T{item.classId})</span>
                  </div>
                  <div class="link-meta tabular">
                    {item.summaryLabel}{item.room ? ` · ${item.room}` : ''}
                  </div>
                </div>
                <a
                  class="link-open"
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Abrir ↗
                </a>
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    </div>

    <footer class="cal-footer">
      <button type="button" class="done-btn" onclick={onClose}>Concluído</button>
    </footer>
  </div>
</dialog>

<style>
  .cal-export-dialog {
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    color: var(--text-main);
    box-shadow: var(--shadow-popover);
    inline-size: min(560px, calc(100dvw - 1.25rem));
    max-block-size: min(86dvh, 720px);
    margin: auto;
  }

  .cal-export-dialog::backdrop {
    background: rgb(0 0 0 / 0.35);
    backdrop-filter: blur(2px);
  }

  .cal-panel {
    display: flex;
    flex-direction: column;
    max-block-size: min(86dvh, 720px);
  }

  .cal-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.05rem 1.25rem 0.85rem;
    border-block-end: 1px solid var(--border);
  }

  .cal-header h2 {
    font-size: var(--text-lg);
  }

  .cal-subtitle {
    margin-block-start: 0.2rem;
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

  .cal-body {
    padding: 1rem 1.25rem;
    display: grid;
    gap: 0.9rem;
    overflow-y: auto;
  }

  .term-box {
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-page);
    display: grid;
    gap: 0.5rem;
  }

  .term-dates {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.65rem;
  }

  .date-field {
    display: grid;
    gap: 0.25rem;
  }

  .date-field span {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-muted);
  }

  .date-field input {
    block-size: 34px;
    padding: 0 0.55rem;
    font-size: var(--text-sm);
    background: var(--bg-surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--text-main);
  }

  .term-source {
    font-size: var(--text-xs);
    color: var(--text-faint);
  }

  .term-error {
    font-size: var(--text-xs);
    color: var(--danger);
    font-weight: 500;
  }

  .primary-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem;
  }

  .gcal-download-btn {
    min-block-size: 36px;
    padding: 0.45rem 1rem;
    font-size: var(--text-sm);
    font-weight: 600;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-fg);
  }

  .gcal-download-btn:hover:not(:disabled) {
    background: var(--accent-hover);
  }

  .gcal-download-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .gcal-import-link {
    display: inline-flex;
    align-items: center;
    min-block-size: 36px;
    padding: 0.45rem 0.85rem;
    font-size: var(--text-sm);
    font-weight: 500;
    text-decoration: none;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    color: var(--text-main);
  }

  .gcal-import-link:hover {
    background: var(--bg-subtle);
    color: var(--text-main);
  }

  .import-hint {
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.5;
  }

  .links-details {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-page);
  }

  .links-details summary {
    padding: 0.6rem 0.85rem;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-main);
    cursor: pointer;
  }

  .links-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-block-start: 1px solid var(--border);
    max-block-size: 210px;
    overflow-y: auto;
  }

  .link-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.5rem 0.85rem;
    border-block-end: 1px solid var(--border);
  }

  .link-row:last-child {
    border-block-end: 0;
  }

  .link-info {
    min-inline-size: 0;
    flex: 1;
  }

  .link-title {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
    font-size: var(--text-xs);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .link-title strong {
    color: var(--accent);
    flex-shrink: 0;
  }

  .link-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
  }

  .link-open {
    flex-shrink: 0;
    padding: 0.25rem 0.55rem;
    font-size: var(--text-xs);
    font-weight: 600;
    text-decoration: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    color: var(--text-main);
  }

  .link-open:hover {
    background: var(--bg-subtle);
  }

  .cal-footer {
    padding: 0.8rem 1.25rem;
    border-block-start: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
  }

  .done-btn {
    min-block-size: 34px;
    padding: 0.35rem 1.05rem;
    font-size: var(--text-sm);
    font-weight: 600;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--bg-subtle);
    color: var(--text-main);
  }

  .done-btn:hover {
    background: var(--bg-hover);
  }
</style>
