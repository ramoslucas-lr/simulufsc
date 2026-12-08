<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    type BitMask,
    CAMPUSES,
    type CampusCode,
    type CatalogData,
    type CatalogManifest,
    type ClassRecord,
    type CourseRecord,
    emptyMask,
    isEmptyMask,
    isSlotSet,
    setSlotInMask,
    UFSC_DAYS,
    UFSC_SLOTS,
  } from '@lib/schedule';
  import {
    type CourseCurriculum,
    type CourseEligibility,
    type CurriculumIndex,
    type CurriculumIndexEntry,
    evaluateCurriculumEligibility,
  } from '@lib/prerequisites';
  import type { SearchHit } from '@lib/search';
  import type { EquivalenceGroup, SolverResponse, SortMode } from '@lib/solver';
  import type { WorkerInboundMessage, WorkerOutboundMessage } from '../workers/scheduler.worker';
  import CalendarExportModal from './CalendarExportModal.svelte';
  import CurriculumModal from './CurriculumModal.svelte';
  import ScheduleGrid from './ScheduleGrid.svelte';
  import TurmaModal from './TurmaModal.svelte';

  interface Props {
    manifest: CatalogManifest;
  }

  interface CoursePref {
    code: string;
    enabled?: boolean;
    pinnedClassId?: string | null;
    disabledClassIds: string[];
  }

  interface PersistedState {
    semester: string;
    campus: CampusCode;
    selected: CoursePref[];
    blockedMask: BitMask;
    sortBy: SortMode;
    onlyWithSeats: boolean;
    hideCancelled: boolean;
  }

  interface PersistedProfile {
    courseId: string | null;
    completedCodes: string[];
  }

  const STORAGE_KEY = 'simulufsc_state_v1';
  const PROFILE_KEY = 'simulufsc_profile_v1';
  const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '');
  const assetUrl = (path: string) => `${BASE_PATH}${path.startsWith('/') ? path : `/${path}`}`;

  let { manifest }: Props = $props();

  const initialDatasets = untrack(() => manifest.datasets);

  const availableSemesters = $derived(
    Array.from(new Set(manifest.datasets.map((d) => d.semester))).sort((a, b) =>
      b.localeCompare(a)
    )
  );

  function defaultDataset() {
    return (
      initialDatasets.find((d) => d.semester === '20271' && d.campus === 'FLO') ??
      initialDatasets.find((d) => d.campus === 'FLO') ??
      initialDatasets[0] ?? {
        semester: '20271',
        campus: 'FLO' as CampusCode,
        file: '/data/20271-FLO.json',
        generatedAt: '',
        source: 'cagr-live' as const,
        courseCount: 0,
        classCount: 0,
      }
    );
  }

  const initialEntry = defaultDataset();

  let semester = $state(initialEntry.semester);
  let campus = $state<CampusCode>(initialEntry.campus);
  let selectedPrefs = $state<CoursePref[]>([]);
  let blockedMask = $state<BitMask>(emptyMask());
  const sortBy: SortMode = 'balanced';
  const onlyWithSeats = false;
  const hideCancelled = true;

  let searchQuery = $state('');
  let searchOpen = $state(false);
  let searchLimit = $state(35);
  let searchHits = $state<SearchHit[]>([]);
  let searchTotal = $state(0);

  let catalog = $state<CatalogData | null>(null);
  let catalogLoading = $state(true);
  let catalogError = $state('');
  let solverResponse = $state<SolverResponse>({
    combinations: [],
    totalFound: 0,
    truncated: false,
    elapsedMs: 0,
    diagnostic: null,
  });

  let inspectedGroup = $state<EquivalenceGroup | null>(null);
  let hoveredPreview = $state<{ courseCode: string; cls: ClassRecord } | null>(null);
  let openTurmaCourseCode = $state<string | null>(null);
  let calendarExportOpen = $state(false);
  let copyFeedback = $state('');
  let liveAnnouncement = $state('');

  let curriculaIndex = $state<CurriculumIndexEntry[]>([]);
  let savedCourseId = $state<string | null>(null);
  let activeCurriculum = $state<CourseCurriculum | null>(null);
  let loadingCurriculum = $state(false);
  let completedCodes = $state<string[]>([]);
  let curriculumModalOpen = $state(false);
  let coursePanelOpen = $state(false);
  let courseFilterMode = $state<'available' | 'all' | 'completed'>('available');
  let courseTypeFilter = $state<'all' | 'Ob' | 'Op'>('all');
  let selectedPhases = $state<number[]>([]);

  let worker: Worker | null = null;
  let searchInputEl: HTMLInputElement | undefined = $state();
  let searchBoxEl: HTMLDivElement | undefined = $state();
  let selectedBarEl: HTMLDivElement | undefined = $state();
  let reqSeq = 0;
  let lastCatalogReq = 0;
  let lastSearchReq = 0;
  let lastSolveReq = 0;
  let hydrated = $state(false);

  const courseByCode = $derived.by(() => {
    const map = new Map<string, CourseRecord>();
    if (catalog) {
      for (const c of catalog.courses) map.set(c.code, c);
    }
    return map;
  });

  const courseNamesMap = $derived.by(() => {
    const map = new Map<string, string>();
    if (catalog) {
      for (const c of catalog.courses) map.set(c.code, c.name);
    }
    return map;
  });

  const courseColorsMap = $derived.by(() => {
    const map = new Map<string, number>();
    selectedPrefs.forEach((p, idx) => map.set(p.code, idx % 8));
    return map;
  });

  const selectedCodesSet = $derived(new Set(selectedPrefs.map((p) => p.code)));

  const offeredCodesSet = $derived.by(() => {
    const set = new Set<string>();
    if (catalog) {
      for (const c of catalog.courses) set.add(c.code);
    }
    return set;
  });

  const eligibilityMap = $derived.by(() => {
    if (!activeCurriculum) return new Map<string, CourseEligibility>();
    return evaluateCurriculumEligibility(activeCurriculum, completedCodes);
  });

  const curriculumStats = $derived.by(() => {
    if (!activeCurriculum) return { completed: 0, available: 0 };
    let completed = 0;
    let available = 0;
    for (const c of activeCurriculum.courses) {
      const el = eligibilityMap.get(c.code);
      if (el?.status === 'completed') completed++;
      else if (el?.status === 'available') available++;
    }
    return { completed, available };
  });

  const availableCurriculumPhases = $derived.by(() => {
    if (!activeCurriculum) return [] as number[];
    const set = new Set<number>();
    for (const c of activeCurriculum.courses) {
      set.add(c.phase);
    }
    return Array.from(set).sort((a, b) => (a === 0 ? 999 : a) - (b === 0 ? 999 : b));
  });

  const completedPhasesSet = $derived.by(() => {
    const done = new Set<number>();
    if (!activeCurriculum) return done;
    for (const ph of availableCurriculumPhases) {
      const inPhase = activeCurriculum.courses.filter((c) => c.phase === ph);
      if (
        inPhase.length > 0 &&
        inPhase.every((c) => eligibilityMap.get(c.code)?.status === 'completed')
      ) {
        done.add(ph);
      }
    }
    return done;
  });

  const courseMatches = $derived.by(() => {
    if (!activeCurriculum) return [];
    const phaseSet = selectedPhases.length > 0 ? new Set(selectedPhases) : null;
    return activeCurriculum.courses
      .map((c) => ({
        course: c,
        eligibility: eligibilityMap.get(c.code),
        offered: offeredCodesSet.has(c.code),
      }))
      .filter((item) => {
        if (!item.offered) return false;
        if (courseFilterMode === 'available' && item.eligibility?.status !== 'available') {
          return false;
        }
        if (courseFilterMode === 'completed' && item.eligibility?.status !== 'completed') {
          return false;
        }
        if (courseTypeFilter === 'Ob' && item.course.type !== 'Ob') return false;
        if (courseTypeFilter === 'Op' && item.course.type === 'Ob') return false;
        if (phaseSet && !phaseSet.has(item.course.phase)) return false;
        return true;
      });
  });

  const courseEmptyMessage = $derived.by((): { done: boolean; text: string } => {
    if (!activeCurriculum || courseFilterMode !== 'available') {
      return {
        done: false,
        text: 'Nenhuma disciplina do curso ofertada neste filtro/semestre.',
      };
    }

    const phaseSet = selectedPhases.length > 0 ? new Set(selectedPhases) : null;
    const scopedCourses = activeCurriculum.courses.filter((c) => {
      if (courseTypeFilter === 'Ob' && c.type !== 'Ob') return false;
      if (courseTypeFilter === 'Op' && c.type === 'Ob') return false;
      if (phaseSet && !phaseSet.has(c.phase)) return false;
      return true;
    });

    if (
      scopedCourses.length > 0 &&
      scopedCourses.every((c) => eligibilityMap.get(c.code)?.status === 'completed')
    ) {
      if (selectedPhases.length === 1) {
        const ph = selectedPhases[0];
        return {
          done: true,
          text: ph === 0 ? 'Optativas concluídas.' : `Fase ${ph} concluída.`,
        };
      }
      if (selectedPhases.length > 1) {
        return { done: true, text: 'Fases selecionadas concluídas.' };
      }
      return { done: true, text: 'Todas as disciplinas deste filtro já foram concluídas.' };
    }

    return {
      done: false,
      text: 'Nenhuma disciplina do curso ofertada neste filtro/semestre.',
    };
  });

  const currentCombo = $derived(solverResponse.combinations[0] ?? null);

  const campusesForSemester = $derived.by(() => {
    const codes = new Set(
      manifest.datasets.filter((d) => d.semester === semester).map((d) => d.campus)
    );
    return CAMPUSES.filter((c) => codes.has(c.code));
  });

  function formatSemesterLabel(sem: string): string {
    return sem.length === 5 ? `${sem.slice(0, 4)}/${sem.slice(4)}` : sem;
  }

  function postToWorker(msg: WorkerInboundMessage) {
    worker?.postMessage($state.snapshot(msg));
  }

  function loadCatalog(sem: string, camp: CampusCode) {
    const entry =
      manifest.datasets.find((d) => d.semester === sem && d.campus === camp) ??
      manifest.datasets.find((d) => d.semester === sem);

    if (!entry) {
      catalogError = 'Catálogo não disponível.';
      catalogLoading = false;
      return;
    }

    semester = entry.semester;
    campus = entry.campus;
    catalogLoading = true;
    catalogError = '';

    fetch(assetUrl(entry.file))
      .then((res) => {
        if (!res.ok) throw new Error(`Erro HTTP ${res.status}`);
        return res.json() as Promise<CatalogData>;
      })
      .then((data) => {
        catalog = data;
        catalogLoading = false;
        const id = ++reqSeq;
        lastCatalogReq = id;
        postToWorker({ type: 'LOAD_CATALOG', requestId: id, catalog: data });
      })
      .catch((err) => {
        catalogLoading = false;
        catalogError = err instanceof Error ? err.message : 'Erro ao carregar catálogo.';
      });
  }

  function triggerSearch() {
    if (!worker || !catalog) return;
    const id = ++reqSeq;
    lastSearchReq = id;
    postToWorker({
      type: 'SEARCH',
      requestId: id,
      query: searchQuery,
      filters: {
        onlyWithSeats,
        hideCancelled,
      },
      limit: searchLimit,
    });
  }

  function triggerSolve() {
    if (!worker || !catalog) return;
    const id = ++reqSeq;
    lastSolveReq = id;

    const selections = selectedPrefs
      .filter((pref) => pref.enabled !== false)
      .map((pref) => {
        const course = courseByCode.get(pref.code);
        let enabledClassIds: string[] | undefined;
        if (pref.pinnedClassId) {
          enabledClassIds = [pref.pinnedClassId];
        } else if (course) {
          const disabledSet = new Set(pref.disabledClassIds);
          enabledClassIds = course.classes
            .filter((c) => !disabledSet.has(c.id))
            .map((c) => c.id);
        }
        return {
          code: pref.code,
          enabledClassIds,
          excludeCancelled: hideCancelled,
          onlyWithSeats,
        };
      });

    postToWorker({
      type: 'SOLVE',
      requestId: id,
      selections,
      blockedMask,
      sortBy,
    });
  }

  function persistState() {
    if (!hydrated) return;
    const payload: PersistedState = {
      semester,
      campus,
      selected: selectedPrefs,
      blockedMask,
      sortBy,
      onlyWithSeats,
      hideCancelled,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  function persistProfile() {
    if (!hydrated) return;
    const payload: PersistedProfile = {
      courseId: savedCourseId,
      completedCodes,
    };
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  function restoreProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedProfile>;
      if (typeof parsed.courseId === 'string' && parsed.courseId.trim()) {
        savedCourseId = parsed.courseId.trim();
      }
      if (Array.isArray(parsed.completedCodes)) {
        completedCodes = parsed.completedCodes.filter((c) => typeof c === 'string');
      }
    } catch {
      // ignore
    }
  }

  function resolveCurriculumEntry(idOrCourseId: string | null): CurriculumIndexEntry | undefined {
    if (!idOrCourseId) return undefined;
    const baseCourseId = idOrCourseId.split('-')[0];
    return (
      curriculaIndex.find((item) => item.id === idOrCourseId) ??
      curriculaIndex.find((item) => item.courseId === idOrCourseId) ??
      curriculaIndex.find((item) => item.courseId === baseCourseId)
    );
  }

  async function loadCurriculaIndex() {
    try {
      const res = await fetch(assetUrl('/data/curricula/index.json'));
      if (!res.ok) return;
      const data = (await res.json()) as CurriculumIndex;
      curriculaIndex = data.curricula;
    } catch {
      // optional
    }
  }

  async function loadCourseCurriculum(idOrCourseId: string | null) {
    selectedPhases = [];
    courseTypeFilter = 'all';
    if (!idOrCourseId) {
      savedCourseId = null;
      activeCurriculum = null;
      coursePanelOpen = false;
      persistProfile();
      return;
    }

    const entry = resolveCurriculumEntry(idOrCourseId);
    const canonicalId = entry?.id ?? idOrCourseId;
    const url = assetUrl(entry?.file ?? `/data/curricula/${encodeURIComponent(canonicalId)}.json`);
    savedCourseId = canonicalId;
    loadingCurriculum = true;
    persistProfile();
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Falha ao carregar currículo');
      activeCurriculum = (await res.json()) as CourseCurriculum;
    } catch {
      activeCurriculum = null;
    } finally {
      loadingCurriculum = false;
    }
  }

  function toggleCompletedCode(code: string) {
    const set = new Set(completedCodes);
    if (set.has(code)) set.delete(code);
    else set.add(code);
    completedCodes = Array.from(set);
    persistProfile();
  }

  function setPhaseCompleted(codes: string[], completed: boolean) {
    const set = new Set(completedCodes);
    for (const c of codes) {
      if (completed) set.add(c);
      else set.delete(c);
    }
    completedCodes = Array.from(set);
    persistProfile();
  }

  function togglePhaseFilter(phase: number) {
    if (selectedPhases.includes(phase)) {
      selectedPhases = selectedPhases.filter((p) => p !== phase);
    } else {
      selectedPhases = [...selectedPhases, phase];
    }
  }

  function addAllFilteredCourses() {
    const next = [...selectedPrefs];
    const seen = new Set(next.map((p) => p.code));
    for (const item of courseMatches) {
      if (!seen.has(item.course.code)) {
        seen.add(item.course.code);
        next.push({
          code: item.course.code,
          enabled: true,
          pinnedClassId: null,
          disabledClassIds: [],
        });
      }
    }
    selectedPrefs = next;
  }

  function restoreInitialState() {
    try {
      const hash = window.location.hash;
      if (hash.startsWith('#s=')) {
        const parsed = JSON.parse(decodeURIComponent(hash.slice(3))) as Partial<PersistedState>;
        if (parsed.semester) semester = parsed.semester;
        if (parsed.campus) campus = parsed.campus;
        if (Array.isArray(parsed.selected)) selectedPrefs = parsed.selected;
        if (Array.isArray(parsed.blockedMask) && parsed.blockedMask.length === 3) {
          blockedMask = parsed.blockedMask as BitMask;
        }
        return;
      }

      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (parsed.semester) semester = parsed.semester;
        if (parsed.campus) campus = parsed.campus;
        if (Array.isArray(parsed.selected)) selectedPrefs = parsed.selected;
        if (Array.isArray(parsed.blockedMask) && parsed.blockedMask.length === 3) {
          blockedMask = parsed.blockedMask as BitMask;
        }
      }
    } catch {
      // ignore
    }
  }

  onMount(() => {
    restoreInitialState();
    restoreProfile();
    hydrated = true;
    loadCurriculaIndex().then(() => {
      if (savedCourseId) {
        loadCourseCurriculum(savedCourseId);
      }
    });

    worker = new Worker(new URL('../workers/scheduler.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
      const msg = event.data;
      if (msg.type === 'CATALOG_READY' && msg.requestId === lastCatalogReq) {
        triggerSearch();
        triggerSolve();
      } else if (msg.type === 'SEARCH_RESULT' && msg.requestId === lastSearchReq) {
        searchHits = msg.result.hits;
        searchTotal = msg.result.totalMatches;
      } else if (msg.type === 'SOLVE_RESULT' && msg.requestId === lastSolveReq) {
        solverResponse = msg.response;
        if (selectedPrefs.length > 0) {
          liveAnnouncement =
            msg.response.totalFound > 0
              ? 'Grade atualizada.'
              : 'Conflito de horário detectado.';
        }
      }
    };

    loadCatalog(semester, campus);

    return () => {
      worker?.terminate();
      worker = null;
    };
  });

  $effect(() => {
    void searchQuery;
    void searchLimit;
    if (hydrated && catalog) {
      triggerSearch();
    }
  });

  $effect(() => {
    void selectedPrefs;
    void blockedMask;
    void sortBy;
    if (hydrated && catalog) {
      triggerSolve();
      persistState();
    }
  });

  function toggleCourse(code: string) {
    if (selectedCodesSet.has(code)) {
      selectedPrefs = selectedPrefs.filter((p) => p.code !== code);
      if (openTurmaCourseCode === code) openTurmaCourseCode = null;
    } else {
      selectedPrefs = [
        ...selectedPrefs,
        { code, enabled: true, pinnedClassId: null, disabledClassIds: [] },
      ];
    }
  }

  function toggleCourseActive(code: string) {
    selectedPrefs = selectedPrefs.map((p) =>
      p.code === code ? { ...p, enabled: p.enabled === false } : p
    );
  }

  function pinClass(code: string, classId: string | null) {
    selectedPrefs = selectedPrefs.map((p) =>
      p.code === code ? { ...p, pinnedClassId: classId, enabled: true } : p
    );
  }

  function formatClassMeetingsShort(cls: ClassRecord): string {
    if (cls.meetings.length === 0) return 'Sem horário fixo';
    return cls.meetings
      .map((m) => {
        const dayShort = UFSC_DAYS.find((d) => d.day === m.day)?.short ?? String(m.day);
        const start = UFSC_SLOTS[m.slotIndex]?.start ?? '';
        return `${dayShort} ${start} (${m.duration})`;
      })
      .join(' · ');
  }

  function toggleClassEnabled(code: string, classId: string) {
    selectedPrefs = selectedPrefs.map((pref) => {
      if (pref.code !== code) return pref;
      const set = new Set(pref.disabledClassIds);
      if (set.has(classId)) set.delete(classId);
      else set.add(classId);
      return { ...pref, pinnedClassId: null, disabledClassIds: Array.from(set) };
    });
  }

  function enableAllClasses(code: string) {
    selectedPrefs = selectedPrefs.map((p) =>
      p.code === code ? { ...p, pinnedClassId: null, disabledClassIds: [] } : p
    );
  }

  function handleToggleSlot(day: number, slotIndex: number, forceValue?: boolean) {
    const nextVal = forceValue ?? !isSlotSet(blockedMask, day, slotIndex);
    blockedMask = setSlotInMask(blockedMask, day, slotIndex, nextVal);
  }

  function handleToggleDay(day: number) {
    let allBlocked = true;
    for (let s = 0; s < UFSC_SLOTS.length; s++) {
      if (!isSlotSet(blockedMask, day, s)) {
        allBlocked = false;
        break;
      }
    }
    let next = blockedMask;
    for (let s = 0; s < UFSC_SLOTS.length; s++) {
      next = setSlotInMask(next, day, s, !allBlocked);
    }
    blockedMask = next;
  }

  function handleToggleHour(slotIndex: number) {
    const daysToToggle = [2, 3, 4, 5, 6, 7];
    const allBlocked = daysToToggle.every((d) => isSlotSet(blockedMask, d, slotIndex));
    let next = blockedMask;
    for (const d of daysToToggle) {
      next = setSlotInMask(next, d, slotIndex, !allBlocked);
    }
    blockedMask = next;
  }

  function clearBlocks() {
    blockedMask = emptyMask();
  }

  function clearSelection() {
    selectedPrefs = [];
    openTurmaCourseCode = null;
  }

  async function copyShareLink() {
    const payload: PersistedState = {
      semester,
      campus,
      selected: selectedPrefs,
      blockedMask,
      sortBy,
      onlyWithSeats,
      hideCancelled,
    };
    const encoded = encodeURIComponent(JSON.stringify(payload));
    const url = `${window.location.origin}${window.location.pathname}#s=${encoded}`;
    window.history.replaceState(null, '', `#s=${encoded}`);
    try {
      await navigator.clipboard.writeText(url);
      copyFeedback = 'Link copiado!';
    } catch {
      copyFeedback = 'Link atualizado';
    }
    setTimeout(() => {
      copyFeedback = '';
    }, 2200);
  }

  function handleWindowPointerDown(e: PointerEvent) {
    const target = e.target as HTMLElement | null;
    if (searchOpen && searchBoxEl && target && !searchBoxEl.contains(target)) {
      searchOpen = false;
    }
    if (openTurmaCourseCode && target) {
      const wrap = target.closest('.sel-chip-wrap');
      if (!wrap || wrap.getAttribute('data-code') !== openTurmaCourseCode) {
        openTurmaCourseCode = null;
        hoveredPreview = null;
      }
    }
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    const isTyping =
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable);

    if (e.key === 'Escape') {
      if (openTurmaCourseCode) {
        openTurmaCourseCode = null;
        hoveredPreview = null;
        return;
      }
      if (searchOpen) {
        searchOpen = false;
        searchInputEl?.blur();
        return;
      }
    }

    if (e.key === '/' && !isTyping) {
      e.preventDefault();
      searchOpen = true;
      searchInputEl?.focus();
    }
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} onpointerdown={handleWindowPointerDown} />

<section class="sim-shell" aria-label="Simulador de grade horária">
  <!-- Top Selection Deck -->
  <div class="control-deck">
    <div class="command-bar">
      <div class="context-group">
        <label class="ctx-select">
          <span class="visually-hidden">Semestre</span>
          <select
            bind:value={semester}
            onchange={() => {
              selectedPrefs = [];
              openTurmaCourseCode = null;
              loadCatalog(semester, campus);
            }}
          >
            {#each availableSemesters as sem}
              <option value={sem}>{formatSemesterLabel(sem)}</option>
            {/each}
          </select>
        </label>

        <label class="ctx-select">
          <span class="visually-hidden">Campus</span>
          <select
            bind:value={campus}
            onchange={() => {
              selectedPrefs = [];
              openTurmaCourseCode = null;
              loadCatalog(semester, campus);
            }}
          >
            {#each campusesForSemester as c}
              <option value={c.code}>{c.name}</option>
            {/each}
          </select>
        </label>
      </div>

      <!-- Search -->
      <div class="search-box" bind:this={searchBoxEl}>
        <label for="course-search" class="visually-hidden">Buscar disciplina, código ou professor</label>
        <div class="search-field">
          <svg class="search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            bind:this={searchInputEl}
            id="course-search"
            type="search"
            class="search-input"
            placeholder="Buscar disciplina, código ou docente..."
            bind:value={searchQuery}
            onfocus={() => (searchOpen = true)}
            oninput={() => {
              searchLimit = 35;
              searchOpen = true;
            }}
          />
          {#if searchQuery}
            <button
              type="button"
              class="search-clear"
              aria-label="Limpar busca"
              onclick={() => {
                searchQuery = '';
                searchInputEl?.focus();
              }}
            >
              ×
            </button>
          {:else}
            <kbd class="search-kbd" aria-hidden="true">/</kbd>
          {/if}
        </div>

        {#if searchOpen}
          <div class="search-popover" role="region" aria-label="Resultados da busca">
            {#if catalogLoading}
              <p class="popover-note">Carregando disciplinas…</p>
            {:else if catalogError}
              <p class="popover-note popover-note--err">{catalogError}</p>
            {:else if searchHits.length === 0}
              <p class="popover-note">Nenhuma disciplina encontrada para "{searchQuery}".</p>
            {:else}
              <ul class="search-results">
                {#each searchHits as hit (hit.code)}
                  {@const added = selectedCodesSet.has(hit.code)}
                  {@const el = activeCurriculum ? eligibilityMap.get(hit.code) : undefined}
                  <li class="hit-item">
                    <div class="hit-main">
                      <div class="hit-top">
                        <span class="hit-code tabular">{hit.code}</span>
                        {#if el}
                          <span
                            class="hit-el"
                            class:hit-el--ok={el.status === 'completed'}
                            class:hit-el--blue={el.status === 'available'}
                          >
                            {el.status === 'completed'
                              ? 'Concluída'
                              : el.status === 'available'
                                ? 'Liberada'
                                : 'Pré-req'}
                          </span>
                        {/if}
                      </div>
                      <div class="hit-name">{hit.name}</div>
                      {#if hit.professorsPreview}
                        <div class="hit-prof">{hit.professorsPreview}</div>
                      {/if}
                    </div>
                    <button
                      type="button"
                      class="hit-btn"
                      class:hit-btn--added={added}
                      aria-pressed={added}
                      aria-label={added ? `Remover ${hit.code} da grade` : `Adicionar ${hit.code} à grade`}
                      onclick={() => toggleCourse(hit.code)}
                    >
                      {added ? '✓' : '+'}
                    </button>
                  </li>
                {/each}
              </ul>
              {#if searchTotal > searchHits.length}
                <button
                  type="button"
                  class="more-btn"
                  onclick={() => (searchLimit += 40)}
                >
                  Ver mais ({searchTotal - searchHits.length})
                </button>
              {/if}
            {/if}
          </div>
        {/if}
      </div>

      <!-- Course Actions -->
      <div class="course-actions">
        {#if activeCurriculum}
          <button
            type="button"
            class="course-drawer-btn"
            class:is-open={coursePanelOpen}
            aria-expanded={coursePanelOpen}
            onclick={() => (coursePanelOpen = !coursePanelOpen)}
          >
            <span>Do meu curso</span>
            <span class="btn-count tabular">{courseMatches.length}</span>
          </button>

          <button
            type="button"
            class="course-edit-btn"
            title={`${activeCurriculum.courseName} · Currículo ${formatSemesterLabel(activeCurriculum.curriculumCode)}`}
            onclick={() => (curriculumModalOpen = true)}
          >
            <span class="course-edit-name">{activeCurriculum.courseName}</span>
            <span class="course-edit-meta tabular">
              {curriculumStats.completed}✓ · {curriculumStats.available} lib.
            </span>
          </button>
        {:else}
          <button
            type="button"
            class="course-setup-btn"
            onclick={() => (curriculumModalOpen = true)}
          >
            Definir meu curso
          </button>
        {/if}
      </div>
    </div>

    <!-- Collapsible Curriculum Course Drawer -->
    {#if activeCurriculum && coursePanelOpen}
      <div class="course-drawer">
        <div class="drawer-toolbar">
          <div class="seg-group" role="group" aria-label="Elegibilidade">
            <button
              type="button"
              class:is-active={courseFilterMode === 'available'}
              onclick={() => (courseFilterMode = 'available')}
            >
              Liberadas
            </button>
            <button
              type="button"
              class:is-active={courseFilterMode === 'all'}
              onclick={() => (courseFilterMode = 'all')}
            >
              Todas
            </button>
            <button
              type="button"
              class:is-active={courseFilterMode === 'completed'}
              onclick={() => (courseFilterMode = 'completed')}
            >
              Concluídas
            </button>
          </div>

          <div class="seg-group" role="group" aria-label="Tipo de disciplina">
            <button
              type="button"
              class:is-active={courseTypeFilter === 'all'}
              onclick={() => (courseTypeFilter = 'all')}
            >
              Obrig. e Opt.
            </button>
            <button
              type="button"
              class:is-active={courseTypeFilter === 'Ob'}
              onclick={() => (courseTypeFilter = 'Ob')}
            >
              Obrigatórias
            </button>
            <button
              type="button"
              class:is-active={courseTypeFilter === 'Op'}
              onclick={() => (courseTypeFilter = 'Op')}
            >
              Optativas
            </button>
          </div>

          {#if availableCurriculumPhases.length > 0}
            <div class="phase-chips" role="group" aria-label="Filtrar por fases">
              <button
                type="button"
                class="phase-chip"
                class:is-active={selectedPhases.length === 0}
                onclick={() => (selectedPhases = [])}
              >
                Todas
              </button>
              {#each availableCurriculumPhases as ph (ph)}
                {@const active = selectedPhases.includes(ph)}
                {@const done = completedPhasesSet.has(ph)}
                <button
                  type="button"
                  class="phase-chip tabular"
                  class:is-active={active}
                  class:is-done={done}
                  aria-pressed={active}
                  title={done ? (ph === 0 ? 'Optativas concluídas' : `Fase ${ph} concluída`) : undefined}
                  onclick={() => togglePhaseFilter(ph)}
                >
                  {ph === 0 ? 'Opt' : `F${ph}`}
                </button>
              {/each}
            </div>
          {/if}

          <div class="drawer-right-actions">
            {#if courseMatches.length > 0 && courseMatches.length <= 10 && courseMatches.some((m) => !selectedCodesSet.has(m.course.code))}
              <button
                type="button"
                class="add-filtered-btn"
                onclick={addAllFilteredCourses}
              >
                + Incluir {courseMatches.filter((m) => !selectedCodesSet.has(m.course.code)).length}
              </button>
            {/if}
            <button
              type="button"
              class="drawer-close-btn"
              aria-label="Recolher lista do curso"
              onclick={() => (coursePanelOpen = false)}
            >
              Fechar
            </button>
          </div>
        </div>

        {#if courseMatches.length === 0}
          <div class="empty-worksheet" class:empty-worksheet--done={courseEmptyMessage.done}>
            <p>{courseEmptyMessage.text}</p>
          </div>
        {:else}
          <div class="course-match-list">
            {#each courseMatches as item (item.course.code)}
              {@const added = selectedCodesSet.has(item.course.code)}
              <button
                type="button"
                class="cm-row"
                class:is-added={added}
                aria-pressed={added}
                title={`${item.course.code} — ${item.course.name}`}
                onclick={() => toggleCourse(item.course.code)}
              >
                <div class="cm-info">
                  <div class="cm-top">
                    <span class="cm-phase tabular">
                      {item.course.phase > 0 ? `F${item.course.phase}` : 'Opt'}
                    </span>
                    <span class="cm-code tabular">{item.course.code}</span>
                    {#if item.eligibility?.status === 'completed'}
                      <span class="cm-tag cm-tag--ok">Feita</span>
                    {:else if item.eligibility?.status === 'available'}
                      <span class="cm-tag cm-tag--blue">Liberada</span>
                    {:else if item.eligibility}
                      <span class="cm-tag cm-tag--lock">
                        {item.eligibility.missingPrereqCodes.length > 0
                          ? item.eligibility.missingPrereqCodes[0]
                          : `${item.eligibility.missingHours}h`}
                      </span>
                    {/if}
                  </div>
                  <div class="cm-name">{item.course.name}</div>
                </div>
                <span class="cm-add-btn" class:is-added={added} aria-hidden="true">
                  {added ? '✓' : '+'}
                </span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    <!-- Selected Courses Strip -->
    <div class="selected-bar" bind:this={selectedBarEl}>
      {#if selectedPrefs.length === 0}
        <p class="selected-empty-hint">
          Adicione disciplinas pela busca acima ou em <strong>Definir meu curso</strong>. Clique nos horários da grade abaixo para bloquear turnos.
        </p>
      {:else}
        <div class="selected-strip">
          {#each selectedPrefs as pref, idx (pref.code)}
            {@const course = courseByCode.get(pref.code)}
            {@const colorIdx = idx % 8}
            {@const isCourseEnabled = pref.enabled !== false}
            {@const disabledSet = new Set(pref.disabledClassIds)}
            {@const isOpen = openTurmaCourseCode === pref.code}

            <div
              class="sel-chip-wrap"
              data-code={pref.code}
              style={`--sc-bar: var(--c${colorIdx}-bar); --sc-bg: var(--c${colorIdx}-bg); --sc-fg: var(--c${colorIdx}-fg);`}
            >
              <div class="sel-chip" class:sel-chip--muted={!isCourseEnabled} class:is-open={isOpen}>
                <input
                  type="checkbox"
                  class="sel-mute-check"
                  checked={isCourseEnabled}
                  aria-label={`Considerar ${pref.code} na simulação`}
                  onchange={() => toggleCourseActive(pref.code)}
                />

                <button
                  type="button"
                  class="sel-chip-label"
                  aria-expanded={isOpen}
                  title={`${course?.name ?? pref.code} — clique para escolher turma`}
                  onclick={() => (openTurmaCourseCode = isOpen ? null : pref.code)}
                >
                  <span class="sel-code tabular">{pref.code}</span>
                  <span class="sel-name">{course?.name ?? pref.code}</span>
                  {#if !pref.pinnedClassId && course}
                    <span class="sel-caret" aria-hidden="true">▾</span>
                  {/if}
                </button>

                {#if pref.pinnedClassId}
                  <button
                    type="button"
                    class="pin-badge tabular"
                    title="Turma fixada — clique para voltar ao modo automático"
                    onclick={() => pinClass(pref.code, null)}
                  >
                    T{pref.pinnedClassId} ×
                  </button>
                {/if}

                <button
                  type="button"
                  class="sel-remove"
                  aria-label={`Remover ${pref.code}`}
                  onclick={() => toggleCourse(pref.code)}
                >
                  ×
                </button>
              </div>

              {#if isOpen && course}
                <div class="turma-popover" role="region" aria-label={`Turmas de ${pref.code}`}>
                  <div class="tp-header">
                    <div>
                      <strong class="tabular">{pref.code}</strong>
                      <span class="tp-subname">{course.name}</span>
                    </div>
                    <button
                      type="button"
                      class="tp-close"
                      aria-label="Fechar lista de turmas"
                      onclick={() => {
                        openTurmaCourseCode = null;
                        hoveredPreview = null;
                      }}
                    >
                      ×
                    </button>
                  </div>

                  <div class="sel-actions">
                    <button
                      type="button"
                      class:is-on={!pref.pinnedClassId && pref.disabledClassIds.length === 0}
                      onclick={() => enableAllClasses(pref.code)}
                    >
                      Automático (todas)
                    </button>
                  </div>

                  <div
                    class="turma-checklist"
                    onpointerleave={() => (hoveredPreview = null)}
                  >
                    {#each course.classes as cls (cls.id)}
                      {@const isPinned = pref.pinnedClassId === cls.id}
                      {@const isIgnored = !pref.pinnedClassId && disabledSet.has(cls.id)}
                      <div
                        class="turma-pick-row"
                        class:is-pinned={isPinned}
                        class:is-ignored={isIgnored}
                        class:turma-cancelled={cls.cancelled}
                        onpointerenter={() => (hoveredPreview = { courseCode: pref.code, cls })}
                      >
                        <button
                          type="button"
                          class="turma-pick-btn"
                          aria-pressed={isPinned}
                          onclick={() => {
                            pinClass(pref.code, isPinned ? null : cls.id);
                          }}
                        >
                          <span class="tp-top">
                            <span class="t-id tabular">T{cls.id}</span>
                            <span class="t-sched">{formatClassMeetingsShort(cls)}</span>
                            <span class="t-seats" class:t-seats--ok={!cls.cancelled && cls.seatsOpen > 0}>
                              {#if cls.cancelled}
                                Cancelada
                              {:else if cls.seatsOpen > 0}
                                {cls.seatsOpen} {cls.seatsOpen === 1 ? 'vaga' : 'vagas'}
                              {:else}
                                Lotada
                              {/if}
                            </span>
                          </span>
                          {#if cls.professors.length > 0}
                            <span class="tp-prof">{cls.professors[0]}</span>
                          {/if}
                        </button>

                        <button
                          type="button"
                          class="turma-ignore-btn"
                          title={isIgnored ? 'Reativar turma no modo automático' : 'Ignorar turma no modo automático'}
                          aria-label={isIgnored ? `Reativar turma ${cls.id}` : `Ignorar turma ${cls.id}`}
                          onclick={() => toggleClassEnabled(pref.code, cls.id)}
                        >
                          {isIgnored ? '+' : '−'}
                        </button>
                      </div>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
      <div class="bar-actions">
        {#if selectedPrefs.length > 0}
          <button
            type="button"
            class="quiet-btn gcal-btn"
            disabled={!currentCombo || currentCombo.groups.length === 0}
            title={currentCombo && currentCombo.groups.length > 0
              ? 'Exportar a grade atual para o Google Agenda'
              : 'Monte uma grade sem conflitos para exportar para o Google Agenda'}
            onclick={() => (calendarExportOpen = true)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
            </svg>
            <span>Google Agenda</span>
          </button>
        {/if}
        {#if selectedPrefs.length > 0}
          <button type="button" class="quiet-btn" onclick={copyShareLink}>
            {copyFeedback || 'Compartilhar'}
          </button>
        {/if}
        {#if !isEmptyMask(blockedMask)}
          <button type="button" class="quiet-btn" onclick={clearBlocks}>Limpar bloqueios</button>
        {/if}
        {#if selectedPrefs.length > 0}
          <button type="button" class="quiet-btn quiet-btn--danger" onclick={clearSelection}>Limpar</button>
        {/if}
      </div>
    </div>
  </div>

  <!-- Full-Width Schedule Section -->
  <div class="calendar-section">

    {#if solverResponse.diagnostic}
      {@const conflictCodes = Array.from(new Set([
        ...solverResponse.diagnostic.blockedConflicts,
        ...solverResponse.diagnostic.pairwiseConflicts.flat(),
      ]))}
      <div class="conflict-banner" role="alert">
        <p>{solverResponse.diagnostic.emptyReason}</p>
        <div class="conflict-actions">
          {#each conflictCodes.slice(0, 3) as cCode}
            <button
              type="button"
              class="conflict-clear"
              onclick={() => toggleCourseActive(cCode)}
            >
              Ocultar {cCode}
            </button>
          {/each}
          {#if solverResponse.diagnostic.blockedConflicts.length > 0}
            <button type="button" class="conflict-clear" onclick={clearBlocks}>
              Limpar bloqueios
            </button>
          {/if}
        </div>
      </div>
    {/if}

    <div class="calendar-frame">
      <ScheduleGrid
        combination={currentCombo}
        conflictPreview={solverResponse.conflictPreview}
        {hoveredPreview}
        courseColors={courseColorsMap}
        courseNames={courseNamesMap}
        {blockedMask}
        onToggleSlot={handleToggleSlot}
        onToggleDay={handleToggleDay}
        onToggleHour={handleToggleHour}
        onInspectBlock={(g) => (inspectedGroup = g)}
      />
    </div>
  </div>

  <div class="visually-hidden" aria-live="polite" aria-atomic="true">
    {liveAnnouncement}
  </div>

  <TurmaModal
    group={inspectedGroup}
    course={inspectedGroup ? (courseByCode.get(inspectedGroup.courseCode) ?? null) : null}
    pinnedClassId={inspectedGroup ? (selectedPrefs.find((p) => p.code === inspectedGroup?.courseCode)?.pinnedClassId ?? null) : null}
    onClose={() => (inspectedGroup = null)}
    onPinClass={(code, cid) => pinClass(code, cid)}
    onRemoveCourse={(code) => toggleCourse(code)}
  />

  <CurriculumModal
    open={curriculumModalOpen}
    {curriculaIndex}
    selectedCourseId={savedCourseId}
    curriculum={activeCurriculum}
    {loadingCurriculum}
    {completedCodes}
    {eligibilityMap}
    offeredCodes={offeredCodesSet}
    selectedInGradeCodes={selectedCodesSet}
    onClose={() => (curriculumModalOpen = false)}
    onSelectCourse={(id) => loadCourseCurriculum(id)}
    onToggleCompleted={(code) => toggleCompletedCode(code)}
    onSetPhaseCompleted={(codes, done) => setPhaseCompleted(codes, done)}
    onToggleInGrade={(code) => toggleCourse(code)}
  />

  <CalendarExportModal
    open={calendarExportOpen}
    {semester}
    combination={currentCombo}
    courseNames={courseNamesMap}
    onClose={() => (calendarExportOpen = false)}
  />
</section>

<style>
  .sim-shell {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  /* Top Control Deck (kept overflow: visible so floating popovers never clip) */
  .control-deck {
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .command-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.65rem 0.85rem;
  }

  .context-group {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    flex-shrink: 0;
  }

  .ctx-select select {
    block-size: 34px;
    padding: 0 0.55rem;
    font-size: var(--text-sm);
    font-weight: 500;
    background: var(--bg-page);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    color: var(--text-main);
  }

  /* Search */
  .search-box {
    position: relative;
    flex: 1 1 260px;
    min-inline-size: 0;
  }

  .search-field {
    position: relative;
    display: flex;
    align-items: center;
  }

  .search-icon {
    position: absolute;
    inset-inline-start: 0.65rem;
    color: var(--text-faint);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    block-size: 34px;
    padding: 0 2rem 0 2rem;
    font-size: var(--text-base);
    background: var(--bg-page);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    color: var(--text-main);
  }

  .search-input:focus {
    border-color: var(--accent);
    background: var(--bg-surface);
  }

  .search-kbd {
    position: absolute;
    inset-inline-end: 0.5rem;
    pointer-events: none;
    color: var(--text-faint);
  }

  .search-clear {
    position: absolute;
    inset-inline-end: 0.4rem;
    inline-size: 22px;
    block-size: 22px;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--bg-subtle);
    color: var(--text-muted);
    display: grid;
    place-items: center;
    font-size: 0.95rem;
    line-height: 1;
  }

  .search-popover {
    position: absolute;
    inset-block-start: calc(100% + 0.35rem);
    inset-inline-start: 0;
    z-index: 40;
    inline-size: min(620px, 100%);
    background: var(--bg-surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    padding: 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .popover-note {
    padding: 0.65rem 0.35rem;
    font-size: var(--text-sm);
    color: var(--text-muted);
  }

  .popover-note--err {
    color: var(--danger);
  }

  .search-results {
    list-style: none;
    margin: 0;
    padding: 0;
    max-block-size: 320px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }

  .hit-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    padding: 0.45rem 0.45rem;
    border-radius: var(--radius-sm);
    content-visibility: auto;
    contain-intrinsic-size: auto 3.5rem;
  }

  .hit-item:hover {
    background: var(--bg-subtle);
  }

  .hit-main {
    min-inline-size: 0;
    flex: 1;
  }

  .hit-top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .hit-code {
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--accent);
  }

  .hit-el {
    font-size: var(--text-xs);
    font-weight: 600;
    padding: 0.02rem 0.4rem;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-muted);
  }

  .hit-el--ok {
    background: var(--ok-bg);
    color: var(--ok);
  }

  .hit-el--blue {
    background: var(--accent-subtle);
    color: var(--accent);
  }

  .hit-name {
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hit-prof {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hit-btn {
    flex-shrink: 0;
    inline-size: 28px;
    block-size: 28px;
    padding: 0;
    font-size: var(--text-sm);
    font-weight: 700;
    background: var(--bg-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    color: var(--text-main);
    display: grid;
    place-items: center;
  }

  .hit-btn:hover {
    background: var(--bg-hover);
  }

  .hit-btn--added {
    background: var(--accent);
    border-color: transparent;
    color: var(--accent-fg);
  }

  .more-btn {
    align-self: center;
    padding: 0.25rem 0.85rem;
    font-size: var(--text-xs);
    font-weight: 500;
    background: var(--bg-subtle);
    border: 0;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
  }

  /* Course actions on right side of Command Bar */
  .course-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-shrink: 0;
  }

  .course-setup-btn,
  .course-drawer-btn,
  .course-edit-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    block-size: 34px;
    padding: 0 0.7rem;
    font-size: var(--text-sm);
    font-weight: 600;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-page);
    color: var(--text-main);
    white-space: nowrap;
  }

  .course-setup-btn {
    color: var(--accent);
    background: var(--accent-subtle);
    border-color: transparent;
  }

  .course-setup-btn:hover {
    filter: brightness(0.97);
  }

  .course-drawer-btn.is-open {
    background: var(--accent-subtle);
    border-color: var(--accent);
    color: var(--accent);
  }

  .btn-count {
    font-size: var(--text-xs);
    padding: 0.05rem 0.38rem;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-main);
  }

  .course-drawer-btn.is-open .btn-count {
    background: var(--accent);
    color: var(--accent-fg);
  }

  .course-edit-btn {
    font-weight: 500;
    max-inline-size: 260px;
  }

  .course-edit-name {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-inline-size: 0;
  }

  .course-edit-meta {
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
  }

  .course-drawer-btn:hover,
  .course-edit-btn:hover {
    background: var(--bg-subtle);
  }

  /* Full-Width Curriculum Drawer */
  .course-drawer {
    border-block-start: 1px solid var(--border);
    padding: 0.7rem 0.85rem;
    display: grid;
    gap: 0.65rem;
    background: var(--bg-page);
  }

  .drawer-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .seg-group {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: var(--radius-sm);
    background: var(--bg-subtle);
    border: 1px solid var(--border);
    gap: 2px;
  }

  .seg-group button {
    block-size: 26px;
    padding: 0 0.5rem;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .seg-group button.is-active {
    background: var(--bg-surface);
    color: var(--text-main);
    font-weight: 600;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.06);
  }

  .phase-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
  }

  .phase-chip {
    block-size: 26px;
    padding: 0 0.5rem;
    font-size: var(--text-xs);
    font-weight: 600;
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background: var(--bg-surface);
    color: var(--text-muted);
  }

  .phase-chip.is-active {
    background: var(--accent-subtle);
    border-color: var(--accent);
    color: var(--accent);
  }

  .phase-chip.is-done {
    background: var(--ok-bg);
    border-color: color-mix(in srgb, var(--ok) 45%, transparent);
    color: var(--ok);
  }

  .phase-chip.is-done.is-active {
    background: var(--ok-bg);
    border-color: var(--ok);
    color: var(--ok);
    box-shadow: 0 0 0 1px var(--ok);
  }

  .drawer-right-actions {
    margin-inline-start: auto;
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .add-filtered-btn {
    block-size: 28px;
    padding: 0 0.65rem;
    font-size: var(--text-xs);
    font-weight: 600;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-fg);
  }

  .drawer-close-btn {
    block-size: 28px;
    padding: 0 0.55rem;
    font-size: var(--text-xs);
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    color: var(--text-muted);
  }

  .drawer-close-btn:hover {
    color: var(--text-main);
    background: var(--bg-subtle);
  }

  .empty-worksheet {
    padding: 0.5rem 0.1rem;
    font-size: var(--text-sm);
    color: var(--text-muted);
  }

  .empty-worksheet--done {
    color: var(--ok);
    font-weight: 600;
  }

  .course-match-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 0.45rem;
    max-block-size: 230px;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    padding-inline-end: 0.15rem;
  }

  .cm-row {
    width: 100%;
    min-inline-size: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.48rem 0.6rem;
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    border: 1px solid var(--border);
    text-align: start;
    cursor: pointer;
    transition: border-color 120ms ease, background-color 120ms ease;
  }

  .cm-row:hover {
    background: var(--bg-subtle);
    border-color: var(--border-strong);
  }

  .cm-row.is-added {
    border-color: var(--accent);
    background: var(--accent-subtle);
  }

  .cm-info {
    min-inline-size: 0;
    flex: 1 1 auto;
    overflow: hidden;
  }

  .cm-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .cm-phase {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-faint);
  }

  .cm-code {
    font-size: var(--text-xs);
    font-weight: 700;
    color: var(--accent);
  }

  .cm-tag {
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 0.02rem 0.38rem;
    border-radius: var(--radius-pill);
  }

  .cm-tag--ok {
    background: var(--ok-bg);
    color: var(--ok);
  }

  .cm-tag--blue {
    background: var(--accent-subtle);
    color: var(--accent);
  }

  .cm-tag--lock {
    background: var(--bg-subtle);
    color: var(--text-muted);
  }

  .cm-name {
    margin-block-start: 0.15rem;
    font-size: var(--text-sm);
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .cm-add-btn {
    flex-shrink: 0;
    inline-size: 26px;
    block-size: 26px;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-weight: 700;
    display: grid;
    place-items: center;
  }

  .cm-add-btn.is-added {
    background: var(--accent);
    color: var(--accent-fg);
  }

  /* Selected Courses Bar */
  .selected-bar {
    border-block-start: 1px solid var(--border);
    padding: 0.55rem 0.85rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
  }

  .bar-actions {
    margin-inline-start: auto;
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.15rem;
  }

  .selected-empty-hint {
    font-size: var(--text-sm);
    color: var(--text-muted);
    line-height: 1.4;
  }

  .selected-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .sel-chip-wrap {
    position: relative;
  }

  .sel-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    block-size: 32px;
    padding: 0 0.35rem 0 0.45rem;
    border-radius: var(--radius-sm);
    background: var(--sc-bg);
    border: 1px solid color-mix(in srgb, var(--sc-bar) 30%, transparent);
    box-shadow: none;
    max-inline-size: 100%;
  }

  .sel-chip.is-open {
    border-color: var(--sc-bar);
    box-shadow: 0 0 0 1px var(--sc-bar);
  }

  .sel-chip--muted {
    opacity: 0.55;
  }

  .sel-mute-check {
    flex-shrink: 0;
    cursor: pointer;
    margin: 0;
  }

  .sel-chip-label {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    border: 0;
    background: transparent;
    padding: 0.1rem 0.15rem;
    border-radius: 4px;
    min-inline-size: 0;
    text-align: start;
  }

  .sel-chip-label:hover {
    background: var(--bg-subtle);
  }

  .sel-code {
    font-size: var(--text-sm);
    font-weight: 700;
    color: var(--sc-fg);
    flex-shrink: 0;
  }

  .sel-name {
    font-size: var(--text-sm);
    color: var(--text-main);
    opacity: 0.85;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-inline-size: 260px;
  }

  .sel-caret {
    flex-shrink: 0;
    font-size: 0.65rem;
    color: var(--text-faint);
  }

  .pin-badge {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-weight: 700;
    padding: 0.12rem 0.42rem;
    border: 0;
    border-radius: 4px;
    background: var(--accent-subtle);
    color: var(--accent);
  }

  .sel-remove {
    flex-shrink: 0;
    inline-size: 22px;
    block-size: 22px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-faint);
    font-size: 0.95rem;
    line-height: 1;
    display: grid;
    place-items: center;
  }

  .sel-remove:hover {
    background: var(--bg-subtle);
    color: var(--danger);
  }

  /* Floating Turma Popover */
  .turma-popover {
    position: absolute;
    inset-block-start: calc(100% + 0.35rem);
    inset-inline-start: 0;
    z-index: 45;
    inline-size: min(410px, calc(100dvw - 2rem));
    background: var(--bg-surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-popover);
    padding: 0.6rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.45rem;
  }

  .tp-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-block-end: 0.35rem;
    border-block-end: 1px solid var(--border);
  }

  .tp-header > div {
    min-inline-size: 0;
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
  }

  .tp-header strong {
    font-size: var(--text-sm);
    color: var(--accent);
    flex-shrink: 0;
  }

  .tp-subname {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tp-close {
    flex-shrink: 0;
    inline-size: 24px;
    block-size: 24px;
    border: 0;
    border-radius: 4px;
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-size: 1rem;
    line-height: 1;
  }

  .sel-actions {
    display: flex;
    gap: 0.35rem;
  }

  .sel-actions button {
    block-size: 26px;
    padding: 0 0.55rem;
    font-size: var(--text-xs);
    font-weight: 500;
    background: var(--bg-subtle);
    border: 0;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
  }

  .sel-actions button:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }

  .sel-actions button.is-on {
    background: var(--accent-subtle);
    color: var(--accent);
    font-weight: 600;
  }

  .turma-checklist {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-inline-size: 0;
    max-block-size: 230px;
    overflow-y: auto;
    padding-inline-end: 0.15rem;
  }

  .turma-pick-row {
    flex-shrink: 0;
    min-inline-size: 0;
    display: flex;
    align-items: stretch;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-page);
    overflow: hidden;
  }

  .turma-pick-row.is-pinned {
    border-color: var(--accent);
    background: var(--accent-subtle);
  }

  .turma-pick-row.is-ignored {
    opacity: 0.48;
  }

  .turma-pick-btn {
    flex: 1 1 auto;
    min-inline-size: 0;
    border: 0;
    background: transparent;
    padding: 0.35rem 0.5rem;
    text-align: start;
    display: grid;
    gap: 0.1rem;
  }

  .turma-pick-btn:hover {
    background: var(--bg-subtle);
  }

  .tp-top {
    display: grid;
    min-inline-size: 0;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.4rem;
    font-size: var(--text-sm);
  }

  .tp-prof {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .turma-ignore-btn {
    flex-shrink: 0;
    inline-size: 26px;
    border: 0;
    border-inline-start: 1px solid var(--border);
    background: transparent;
    color: var(--text-muted);
    font-weight: 700;
    font-size: var(--text-sm);
  }

  .turma-ignore-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }

  .turma-cancelled {
    opacity: 0.55;
  }

  .t-id {
    font-weight: 700;
  }

  .t-sched {
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .t-seats {
    font-size: var(--text-xs);
    color: var(--text-faint);
  }

  .t-seats--ok {
    color: var(--ok);
    font-weight: 600;
  }

  /* Full-Width Schedule Section */
  .calendar-section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-inline-size: 0;
  }

  .quiet-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    block-size: 30px;
    padding: 0 0.6rem;
    font-size: var(--text-xs);
    font-weight: 500;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
  }

  .quiet-btn:hover {
    background: var(--bg-subtle);
    color: var(--text-main);
  }

  .quiet-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .quiet-btn:disabled:hover {
    background: transparent;
    color: var(--text-muted);
  }

  .quiet-btn--danger:hover {
    color: var(--danger);
    border-color: var(--danger-border);
    background: var(--danger-bg);
  }

  .conflict-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.55rem 0.85rem;
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-md);
    background: var(--danger-bg);
    color: var(--danger);
    font-size: var(--text-sm);
    font-weight: 500;
  }

  .conflict-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .conflict-clear {
    block-size: 26px;
    padding: 0 0.6rem;
    font-size: var(--text-xs);
    font-weight: 600;
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-sm);
    background: var(--bg-surface);
    color: var(--danger);
  }

  .conflict-clear:hover {
    background: var(--danger);
    color: #ffffff;
  }

  .calendar-frame {
    background: var(--bg-surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  @media (max-width: 768px) {
    .command-bar {
      padding: 0.6rem 0.7rem;
    }

    .sel-name {
      max-inline-size: 200px;
    }

    .context-group {
      width: 100%;
    }

    .ctx-select {
      flex: 1;
    }

    .ctx-select select {
      width: 100%;
    }

    .search-kbd {
      display: none;
    }

    .course-actions {
      width: 100%;
    }

    .course-setup-btn {
      flex: 1;
      justify-content: center;
    }

    .course-drawer-btn {
      flex: 0 0 auto;
    }

    .course-edit-btn {
      flex: 1 1 auto;
      min-inline-size: 0;
      max-inline-size: none;
    }

    .search-popover {
      inline-size: 100%;
    }

    .turma-popover {
      position: fixed;
      inset-inline: 0.75rem;
      inset-block-end: 0.75rem;
      inset-block-start: auto;
      inline-size: auto;
    }
  }
</style>
