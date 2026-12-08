<script lang="ts">
  import { UFSC_DAYS, formatTimeRange, type CourseRecord } from '@lib/schedule';
  import type { EquivalenceGroup } from '@lib/solver';

  interface Props {
    group: EquivalenceGroup | null;
    course: CourseRecord | null;
    pinnedClassId: string | null;
    onClose: () => void;
    onPinClass: (courseCode: string, classId: string | null) => void;
    onRemoveCourse: (code: string) => void;
  }

  let { group, course, pinnedClassId, onClose, onPinClass, onRemoveCourse }: Props = $props();
  let dialogEl: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialogEl) return;
    if (group && !dialogEl.open) {
      dialogEl.showModal();
    } else if (!group && dialogEl.open) {
      dialogEl.close();
    }
  });

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === dialogEl) {
      onClose();
    }
  }

  function formatDayShort(day: number): string {
    return UFSC_DAYS.find((d) => d.day === day)?.short ?? String(day);
  }
</script>

<dialog
  bind:this={dialogEl}
  class="turma-dialog"
  aria-labelledby="turma-dialog-title"
  onclose={onClose}
  onclick={handleBackdropClick}
>
  {#if group}
    <div class="dialog-panel">
      <header class="dialog-header">
        <div>
          <p class="dialog-code tabular">{group.courseCode} · {course?.hours ?? 0} horas-aula</p>
          <h2 id="turma-dialog-title">{course?.name ?? group.courseCode}</h2>
        </div>
        <button type="button" class="dialog-close" onclick={onClose} aria-label="Fechar detalhes">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </header>

      <div class="dialog-body">
        <div class="dialog-meetings">
          <h3>Horários deste encaixe</h3>
          {#if group.primaryClass.meetings.length > 0}
            <div class="meeting-pills">
              {#each group.primaryClass.meetings as m}
                <span class="meeting-pill tabular">
                  <strong>{formatDayShort(m.day)}</strong> {formatTimeRange(m.slotIndex, m.duration)}
                  {#if m.room}
                    <span class="muted">· {m.room}</span>
                  {/if}
                </span>
              {/each}
            </div>
          {:else}
            <p class="muted">Sem horário fixo cadastrado no CAGR.</p>
          {/if}
        </div>

        <div class="dialog-classes">
          <h3>
            Turmas neste horário ({group.equivalentClasses.length})
          </h3>
          <div class="turma-list">
            {#each group.equivalentClasses as cls (cls.id)}
              {@const isPinned = pinnedClassId === cls.id}
              <div class="turma-card" class:turma-card--pinned={isPinned}>
                <div class="turma-card-top">
                  <span class="turma-id tabular">Turma {cls.id}</span>
                  <div class="turma-badges">
                    {#if cls.cancelled}
                      <span class="badge badge--danger">Cancelada</span>
                    {:else if cls.seatsOpen > 0}
                      <span class="badge badge--ok">{cls.seatsOpen} vagas livres</span>
                    {:else}
                      <span class="badge badge--warn">Lotada</span>
                    {/if}
                    {#if cls.waitlist > 0}
                      <span class="badge badge--neutral">{cls.waitlist} na fila</span>
                    {/if}
                    <button
                      type="button"
                      class="pin-btn"
                      class:is-pinned={isPinned}
                      onclick={() => onPinClass(group.courseCode, isPinned ? null : cls.id)}
                    >
                      {isPinned ? '✓ Fixada' : 'Fixar turma'}
                    </button>
                  </div>
                </div>

                <p class="turma-meta tabular">
                  Ofertadas: {cls.seatsOffered} · Ocupadas: {cls.seatsOccupied}
                  {#if cls.specialStudents > 0}
                    · Especiais: {cls.specialStudents}
                  {/if}
                </p>

                {#if cls.targetCourse}
                  <p class="turma-target">Público: {cls.targetCourse}</p>
                {/if}

                <p class="turma-profs">
                  Docente: {cls.professors.length > 0 ? cls.professors.join(' · ') : 'A definir'}
                </p>
              </div>
            {/each}
          </div>
        </div>
      </div>

      <footer class="dialog-footer">
        <button
          type="button"
          class="btn-danger-ghost"
          onclick={() => {
            onRemoveCourse(group.courseCode);
            onClose();
          }}
        >
          Remover disciplina
        </button>
        <button type="button" class="btn-primary" onclick={onClose}>Concluído</button>
      </footer>
    </div>
  {/if}
</dialog>

<style>
  .turma-dialog {
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
    color: var(--text-main);
    box-shadow: var(--shadow-popover);
    max-inline-size: min(540px, calc(100dvw - 1.5rem));
    max-block-size: min(85dvh, 720px);
    margin: auto;
  }

  .turma-dialog::backdrop {
    background: rgb(0 0 0 / 0.35);
    backdrop-filter: blur(2px);
  }

  .dialog-panel {
    display: flex;
    flex-direction: column;
    max-block-size: min(85dvh, 720px);
  }

  .dialog-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.1rem 1.25rem 0.9rem;
    border-block-end: 1px solid var(--border);
  }

  .dialog-code {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--accent);
    margin-block-end: 0.2rem;
  }

  .dialog-header h2 {
    font-size: 1.08rem;
    line-height: 1.3;
  }

  .dialog-close {
    display: inline-grid;
    place-items: center;
    inline-size: 34px;
    block-size: 34px;
    flex-shrink: 0;
    background: var(--bg-subtle);
    border: 0;
    border-radius: var(--radius-pill);
    color: var(--text-muted);
  }

  .dialog-close:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }

  .dialog-body {
    padding: 1rem 1.25rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: grid;
    gap: 1.15rem;
  }

  .dialog-body h3 {
    font-size: 0.76rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    margin-block-end: 0.5rem;
  }

  .meeting-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .meeting-pill {
    padding: 0.35rem 0.65rem;
    border-radius: var(--radius-sm);
    background: var(--bg-subtle);
    font-size: 0.82rem;
  }

  .muted {
    color: var(--text-muted);
  }

  .turma-list {
    display: grid;
    gap: 0.55rem;
  }

  .turma-card {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-sidebar);
    padding: 0.75rem 0.9rem;
    display: grid;
    gap: 0.3rem;
  }

  .turma-card--pinned {
    border-color: var(--accent);
    background: var(--accent-subtle);
  }

  .turma-card-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .turma-id {
    font-size: 0.88rem;
    font-weight: 600;
  }

  .turma-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .badge {
    font-size: 0.72rem;
    padding: 0.12rem 0.5rem;
    border-radius: var(--radius-pill);
    font-weight: 600;
  }

  .badge--ok {
    background: var(--ok-bg);
    color: var(--ok);
  }

  .badge--warn {
    background: var(--warn-bg);
    color: var(--warn);
  }

  .badge--danger {
    background: var(--danger-bg);
    color: var(--danger);
  }

  .badge--neutral {
    background: var(--bg-surface);
    color: var(--text-muted);
    border: 1px solid var(--border);
  }

  .pin-btn {
    padding: 0.14rem 0.55rem;
    font-size: 0.72rem;
    font-weight: 600;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--bg-surface);
    color: var(--text-main);
  }

  .pin-btn.is-pinned {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-fg);
  }

  .turma-meta,
  .turma-target,
  .turma-profs {
    font-size: 0.8rem;
    color: var(--text-muted);
  }

  .dialog-footer {
    padding: 0.85rem 1.25rem;
    border-block-start: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
  }

  .btn-danger-ghost {
    min-block-size: 36px;
    padding: 0.4rem 0.8rem;
    font-size: 0.82rem;
    font-weight: 500;
    background: transparent;
    border: 0;
    color: var(--danger);
    border-radius: var(--radius-sm);
  }

  .btn-danger-ghost:hover {
    background: var(--danger-bg);
  }

  .btn-primary {
    min-block-size: 36px;
    padding: 0.4rem 1.1rem;
    font-size: 0.84rem;
    font-weight: 600;
    background: var(--accent);
    border: 0;
    color: var(--accent-fg);
    border-radius: var(--radius-pill);
  }

  .btn-primary:hover {
    background: var(--accent-hover);
  }
</style>
