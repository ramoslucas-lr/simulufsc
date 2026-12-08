<script lang="ts">
  import {
    type BitMask,
    type ClassRecord,
    hasConflict,
    isEmptyMask,
    isSlotSet,
    UFSC_DAYS,
    UFSC_SLOTS,
  } from '@lib/schedule';
  import type { ConflictPreview, EquivalenceGroup, ScheduleCombination } from '@lib/solver';

  interface Props {
    combination: ScheduleCombination | null;
    conflictPreview: ConflictPreview | null;
    hoveredPreview: { courseCode: string; cls: ClassRecord } | null;
    courseColors: Map<string, number>;
    courseNames: Map<string, string>;
    blockedMask: BitMask;
    onToggleSlot: (day: number, slotIndex: number, forceValue?: boolean) => void;
    onToggleDay: (day: number) => void;
    onToggleHour: (slotIndex: number) => void;
    onInspectBlock: (group: EquivalenceGroup) => void;
  }

  let {
    combination,
    conflictPreview,
    hoveredPreview,
    courseColors,
    courseNames,
    blockedMask,
    onToggleSlot,
    onToggleDay,
    onToggleHour,
    onInspectBlock,
  }: Props = $props();

  let dragActive = $state(false);
  let dragTargetValue = $state(true);

  const visibleDays = UFSC_DAYS;

  interface PlacedSlotItem {
    key: string;
    colorIdx: number;
    group: EquivalenceGroup;
    room: string;
    courseName: string;
  }

  interface PlacedCell {
    cellKey: string;
    col: number;
    rowStart: number;
    isConflict: boolean;
    items: PlacedSlotItem[];
  }

  const activeGroups = $derived.by((): EquivalenceGroup[] => {
    if (combination) return combination.groups;
    if (conflictPreview) {
      return conflictPreview.placements.map((p) => ({
        courseCode: p.courseCode,
        mask: p.primaryClass.mask,
        primaryClass: p.primaryClass,
        equivalentClasses: p.equivalentClasses,
      }));
    }
    return [];
  });

  const conflictSlotSet = $derived(
    new Set(conflictPreview?.conflictingSlotKeys ?? [])
  );

  const placedCells = $derived.by(() => {
    const byCell = new Map<string, PlacedCell>();

    for (const group of activeGroups) {
      const colorIdx = courseColors.get(group.courseCode) ?? 0;
      const courseName = courseNames.get(group.courseCode) ?? '';

      for (let mIdx = 0; mIdx < group.primaryClass.meetings.length; mIdx++) {
        const m = group.primaryClass.meetings[mIdx];
        const colIdx = visibleDays.findIndex((d) => d.day === m.day);
        if (colIdx === -1) continue;
        const clampedSpan = Math.min(UFSC_SLOTS.length - m.slotIndex, m.duration);
        for (let offset = 0; offset < clampedSpan; offset++) {
          const slotRow = m.slotIndex + offset;
          const cellKey = `${colIdx + 2}:${slotRow + 2}`;
          let cell = byCell.get(cellKey);
          if (!cell) {
            cell = {
              cellKey,
              col: colIdx + 2,
              rowStart: slotRow + 2,
              isConflict: conflictSlotSet.has(`${m.day}:${slotRow}`),
              items: [],
            };
            byCell.set(cellKey, cell);
          }
          cell.items.push({
            key: `${group.courseCode}-${group.primaryClass.id}-${m.day}-${slotRow}-${mIdx}`,
            colorIdx,
            group,
            room: m.room,
            courseName,
          });
          if (cell.items.length > 1) {
            cell.isConflict = true;
          }
        }
      }
    }

    return Array.from(byCell.values());
  });

  interface HoverSlot {
    key: string;
    col: number;
    rowStart: number;
    collides: boolean;
  }

  const hoverSlots = $derived.by(() => {
    if (!hoveredPreview) return [] as HoverSlot[];
    const list: HoverSlot[] = [];
    const otherGroups = activeGroups.filter((g) => g.courseCode !== hoveredPreview.courseCode);

    for (let mIdx = 0; mIdx < hoveredPreview.cls.meetings.length; mIdx++) {
      const m = hoveredPreview.cls.meetings[mIdx];
      const colIdx = visibleDays.findIndex((d) => d.day === m.day);
      if (colIdx === -1) continue;
      const clampedSpan = Math.min(UFSC_SLOTS.length - m.slotIndex, m.duration);
      for (let offset = 0; offset < clampedSpan; offset++) {
        const slotRow = m.slotIndex + offset;
        let collides = isSlotSet(blockedMask, m.day, slotRow);
        if (!collides) {
          for (const og of otherGroups) {
            if (isSlotSet(og.mask, m.day, slotRow)) {
              collides = true;
              break;
            }
          }
        }
        list.push({
          key: `hov-${m.day}-${slotRow}-${mIdx}`,
          col: colIdx + 2,
          rowStart: slotRow + 2,
          collides,
        });
      }
    }
    return list;
  });

  const asyncGroups = $derived.by(() =>
    activeGroups.filter((g) => isEmptyMask(g.mask))
  );

  function handleSlotPointerDown(day: number, slotIndex: number, e: PointerEvent) {
    if (e.button !== 0) return;
    const nextVal = !isSlotSet(blockedMask, day, slotIndex);
    dragActive = true;
    dragTargetValue = nextVal;
    onToggleSlot(day, slotIndex, nextVal);
  }

  function handleSlotPointerEnter(day: number, slotIndex: number) {
    if (!dragActive) return;
    onToggleSlot(day, slotIndex, dragTargetValue);
  }

  function stopDrag() {
    dragActive = false;
  }

  void hasConflict;
</script>

<svelte:window onpointerup={stopDrag} onpointercancel={stopDrag} />

<div class="grid-wrapper">
  <div
    class="schedule-grid"
    role="grid"
    aria-label="Grade horária semanal"
  >
    <div class="grid-corner" aria-hidden="true"></div>

    {#each visibleDays as day, idx (day.day)}
      <button
        type="button"
        class="day-header"
        style={`grid-column: ${idx + 2}; grid-row: 1;`}
        title={`Bloquear ou liberar ${day.label}`}
        onclick={() => onToggleDay(day.day)}
      >
        <span>{day.short}</span>
      </button>
    {/each}

    {#each UFSC_SLOTS as slot, sIdx (slot.code)}
      {@const isShiftEdge = sIdx === 5 || sIdx === 10}
      <button
        type="button"
        class="time-cell tabular"
        class:shift-edge={isShiftEdge}
        style={`grid-column: 1; grid-row: ${sIdx + 2};`}
        title={`Bloquear ou liberar horário ${slot.start}`}
        onclick={() => onToggleHour(sIdx)}
      >
        {slot.start}
      </button>

      {#each visibleDays as day, dIdx (day.day)}
        {@const blocked = isSlotSet(blockedMask, day.day, sIdx)}
        <button
          type="button"
          class="slot-cell"
          class:slot-cell--blocked={blocked}
          class:shift-edge={isShiftEdge}
          style={`grid-column: ${dIdx + 2}; grid-row: ${sIdx + 2};`}
          aria-label={`${day.label} ${slot.start}–${slot.end}${blocked ? ' (bloqueado)' : ''}`}
          aria-pressed={blocked}
          onpointerdown={(e) => handleSlotPointerDown(day.day, sIdx, e)}
          onpointerenter={() => handleSlotPointerEnter(day.day, sIdx)}
        >
          {#if blocked}
            <span class="blocked-pill" aria-hidden="true"></span>
          {/if}
        </button>
      {/each}
    {/each}

    {#each placedCells as cell (cell.cellKey)}
      {#if !cell.isConflict && cell.items.length === 1}
        {@const item = cell.items[0]}
        {@const extraCount = item.group.equivalentClasses.length - 1}
        <button
          type="button"
          class="class-block"
          style={`grid-column: ${cell.col}; grid-row: ${cell.rowStart}; --cb-bar: var(--c${item.colorIdx}-bar); --cb-bg: var(--c${item.colorIdx}-bg); --cb-fg: var(--c${item.colorIdx}-fg);`}
          onclick={() => onInspectBlock(item.group)}
        >
          <span class="cb-head">
            <span class="cb-code tabular">{item.group.courseCode}</span>
            {#if item.room && item.room !== 'AUX-ALOCAR'}
              <span class="cb-room tabular">{item.room}</span>
            {/if}
          </span>

          <span class="cb-sub">
            {#if item.courseName}
              <span class="cb-name-line">{item.courseName}</span>
            {/if}
            <span class="cb-sub-meta">
              <span class="cb-turma tabular">T{item.group.primaryClass.id}</span>
              {#if extraCount > 0}
                <span class="cb-eq">+{extraCount}</span>
              {/if}
            </span>
          </span>
        </button>
      {:else}
        <div
          class="conflict-cell-group"
          style={`grid-column: ${cell.col}; grid-row: ${cell.rowStart};`}
          role="group"
          aria-label={`Conflito de horário (${cell.items.map((i) => i.group.courseCode).join(' × ')})`}
        >
          {#each cell.items as item (item.key)}
            <button
              type="button"
              class="conflict-mini-block"
              style={`--cb-bar: var(--c${item.colorIdx}-bar); --cb-bg: var(--c${item.colorIdx}-bg); --cb-fg: var(--c${item.colorIdx}-fg);`}
              title={`${item.group.courseCode} · ${item.courseName} (Turma ${item.group.primaryClass.id})`}
              onclick={() => onInspectBlock(item.group)}
            >
              <span class="cm-code tabular">{item.group.courseCode}</span>
              <span class="cm-turma tabular">T{item.group.primaryClass.id}</span>
            </button>
          {/each}
        </div>
      {/if}
    {/each}

    {#each hoverSlots as hs (hs.key)}
      <div
        class="hover-ghost"
        class:hover-ghost--conflict={hs.collides}
        style={`grid-column: ${hs.col}; grid-row: ${hs.rowStart};`}
        aria-hidden="true"
      >
        <span class="hg-code tabular">{hoveredPreview?.courseCode}</span>
      </div>
    {/each}
  </div>

  {#if asyncGroups.length > 0}
    <div class="async-tray" aria-label="Disciplinas sem horário fixo">
      <span class="async-label">Sem horário fixo</span>
      <div class="async-chips">
        {#each asyncGroups as g (g.courseCode)}
          {@const cIdx = courseColors.get(g.courseCode) ?? 0}
          <button
            type="button"
            class="async-chip"
            style={`--cb-bar: var(--c${cIdx}-bar); --cb-bg: var(--c${cIdx}-bg); --cb-fg: var(--c${cIdx}-fg);`}
            onclick={() => onInspectBlock(g)}
          >
            <span class="async-dot"></span>
            <strong>{g.courseCode}</strong>
            <span>{courseNames.get(g.courseCode) ?? ''}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .grid-wrapper {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-inline-size: 0;
  }

  .schedule-grid {
    display: grid;
    grid-template-columns: 52px repeat(6, minmax(0, 1fr));
    grid-template-rows: 34px repeat(14, 44px);
    background: var(--bg-surface);
    contain: layout style paint;
    user-select: none;
  }

  .grid-corner {
    grid-column: 1;
    grid-row: 1;
    border-block-end: 1px solid var(--border);
    border-inline-end: 1px solid var(--border);
  }

  .day-header {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.2rem;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-muted);
    background: var(--bg-page);
    border: 0;
    border-block-end: 1px solid var(--border);
  }

  .day-header span {
    padding: 0.2rem 0.65rem;
    border-radius: var(--radius-pill);
    transition: background-color 120ms ease, color 120ms ease;
  }

  .day-header:hover span {
    background: var(--bg-subtle);
    color: var(--text-main);
  }

  .time-cell {
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    padding: 0.2rem 0.55rem 0 0;
    font-size: 0.7rem;
    font-weight: 500;
    color: var(--text-faint);
    background: transparent;
    border: 0;
    border-inline-end: 1px solid var(--border);
  }

  .time-cell:hover {
    color: var(--text-main);
  }

  .slot-cell {
    position: relative;
    background: transparent;
    border: 0;
    border-inline-end: 1px solid var(--border-grid);
    border-block-end: 1px solid var(--border-grid);
    padding: 2px 3px;
    display: flex;
    align-items: stretch;
  }

  .slot-cell:hover {
    background: var(--bg-sidebar);
  }

  .blocked-pill {
    flex: 1;
    border-radius: var(--radius-sm);
    background: repeating-linear-gradient(
      -45deg,
      var(--blocked-bg),
      var(--blocked-bg) 5px,
      transparent 5px,
      transparent 10px
    );
    border: 1px dashed var(--border-strong);
  }

  .shift-edge {
    border-block-start: 1px solid var(--border-strong);
  }

  .time-cell.shift-edge {
    border-block-start: 0;
  }

  .class-block {
    z-index: 2;
    margin: 2px 3px;
    padding: 0.22rem 0.45rem;
    background: var(--cb-bg);
    color: var(--cb-fg);
    border: 0;
    border-radius: 7px;
    box-shadow: inset 3px 0 0 var(--cb-bar);
    text-align: start;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.08rem;
    overflow: hidden;
    min-inline-size: 0;
    transition: filter 120ms ease;
  }

  .class-block:hover {
    filter: brightness(0.96);
  }

  .cb-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem;
    min-inline-size: 0;
  }

  .cb-code {
    font-size: 0.78rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .cb-room {
    font-size: 0.68rem;
    opacity: 0.8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cb-sub {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem;
    min-inline-size: 0;
    font-size: 0.72rem;
    opacity: 0.88;
  }

  .cb-name-line {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-inline-size: 0;
    font-weight: 500;
  }

  .cb-sub-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    flex-shrink: 0;
    min-inline-size: 0;
  }

  .cb-turma {
    font-size: 0.62rem;
    opacity: 0.8;
    min-inline-size: 0;
  }

  .cb-eq {
    font-size: 0.62rem;
    padding: 0 0.28rem;
    border-radius: var(--radius-pill);
    background: rgb(255 255 255 / 0.55);
    font-weight: 700;
    flex-shrink: 0;
  }

  :global(:root[data-theme='dark']) .cb-eq {
    background: rgb(0 0 0 / 0.25);
  }

  /* Side-by-side Conflict Slot */
  .conflict-cell-group {
    z-index: 3;
    margin: 2px 3px;
    padding: 2px;
    display: flex;
    gap: 2px;
    border-radius: 7px;
    background: var(--danger-bg);
    box-shadow: inset 0 0 0 1.5px var(--danger);
    overflow: hidden;
    min-inline-size: 0;
  }

  .conflict-mini-block {
    flex: 1 1 0;
    min-inline-size: 0;
    border: 0;
    border-radius: 5px;
    background: var(--cb-bg);
    color: var(--cb-fg);
    box-shadow: inset 2px 0 0 var(--cb-bar);
    padding: 0.1rem 0.28rem;
    display: flex;
    flex-direction: column;
    justify-content: center;
    text-align: start;
    overflow: hidden;
  }

  .conflict-mini-block:hover {
    filter: brightness(0.94);
  }

  .cm-code {
    font-size: 0.64rem;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cm-turma {
    font-size: 0.58rem;
    opacity: 0.85;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Hover Live Ghost Preview */
  .hover-ghost {
    z-index: 4;
    pointer-events: none;
    margin: 2px 3px;
    padding: 0.2rem 0.4rem;
    border-radius: 7px;
    border: 1.5px dashed var(--accent);
    background: var(--accent-subtle);
    opacity: 0.85;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .hover-ghost--conflict {
    border-color: var(--danger);
    background: var(--danger-bg);
  }

  .hg-code {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--accent);
  }

  .hover-ghost--conflict .hg-code {
    color: var(--danger);
  }

  .async-tray {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.6rem 0.85rem;
    border-radius: var(--radius-md);
    background: var(--bg-sidebar);
  }

  .async-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 600;
  }

  .async-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .async-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.3rem 0.65rem;
    font-size: 0.78rem;
    background: var(--cb-bg);
    color: var(--cb-fg);
    border: 0;
    border-radius: var(--radius-pill);
  }

  .async-dot {
    inline-size: 7px;
    block-size: 7px;
    border-radius: var(--radius-pill);
    background: var(--cb-bar);
  }

  @media (max-width: 640px) {
    .schedule-grid {
      grid-template-columns: 36px repeat(6, minmax(0, 1fr));
      grid-template-rows: 32px repeat(14, 36px);
    }

    .time-cell {
      padding: 0.15rem 0.3rem 0 0;
      font-size: 0.64rem;
    }

    .day-header {
      font-size: 0.72rem;
    }

    .day-header span {
      padding: 0.15rem 0.35rem;
    }

    .class-block {
      margin: 1px 1.5px;
      padding: 0.15rem 0.24rem;
      border-radius: 5px;
    }

    .cb-code {
      font-size: 0.61rem;
    }

    .cb-room,
    .cb-name-line {
      display: none;
    }

    .cb-sub {
      font-size: 0.56rem;
    }

    .cb-sub-meta {
      width: 100%;
      justify-content: space-between;
    }

    .cb-turma {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1 1 auto;
    }

    .cb-eq {
      flex-shrink: 0;
      font-size: 0.54rem;
      padding: 0 0.2rem;
    }

    .conflict-cell-group {
      margin: 1px;
      padding: 1px;
      border-radius: 5px;
    }

    .cm-turma {
      display: none;
    }

    .cm-code {
      font-size: 0.56rem;
    }
  }
</style>
