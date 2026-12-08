import {
  type BitMask,
  type ClassRecord,
  type CourseRecord,
  countDailyGaps,
  countDaysUsed,
  countMaskBits,
  emptyMask,
  hasConflict,
  isSlotSet,
  maskKey,
  mergeMasks,
  UFSC_DAYS,
  UFSC_SLOTS,
} from './schedule';

export type SortMode = 'balanced' | 'fewest_days' | 'fewest_gaps' | 'open_seats';

export interface SolverCourseInput {
  course: CourseRecord;
  enabledClassIds?: string[];
  excludeCancelled?: boolean;
  onlyWithSeats?: boolean;
}

export interface EquivalenceGroup {
  courseCode: string;
  mask: BitMask;
  primaryClass: ClassRecord;
  equivalentClasses: ClassRecord[];
}

export interface ScheduleCombination {
  mask: BitMask;
  groups: EquivalenceGroup[];
  daysUsed: number;
  gaps: number;
  totalSlots: number;
  totalHours: number;
  openSeatScore: number;
  variantCount: number;
}

export interface ConflictDiagnostic {
  blockedConflicts: string[];
  pairwiseConflicts: [string, string][];
  emptyReason?: string;
}

export interface ConflictPlacement {
  courseCode: string;
  primaryClass: ClassRecord;
  equivalentClasses: ClassRecord[];
}

export interface ConflictPreview {
  placements: ConflictPlacement[];
  conflictingSlotKeys: string[];
}

export interface SolverRequest {
  courses: SolverCourseInput[];
  blockedMask: BitMask;
  sortBy: SortMode;
  maxResults?: number;
  maxCountExplore?: number;
}

export interface SolverResponse {
  combinations: ScheduleCombination[];
  totalFound: number;
  truncated: boolean;
  elapsedMs: number;
  diagnostic: ConflictDiagnostic | null;
  conflictPreview: ConflictPreview | null;
}

interface PreparedCourse {
  code: string;
  hours: number;
  groups: EquivalenceGroup[];
}

function classRank(cls: ClassRecord): number {
  const cancelPenalty = cls.cancelled ? -1_000_000 : 0;
  const seatWeight = cls.seatsOpen > 0 ? 10_000 + cls.seatsOpen : -cls.waitlist;
  return cancelPenalty + seatWeight;
}

function buildEquivalenceGroups(input: SolverCourseInput, blockedMask: BitMask): {
  groups: EquivalenceGroup[];
  hadActiveClasses: boolean;
} {
  const allowedSet = input.enabledClassIds ? new Set(input.enabledClassIds) : null;
  const excludeCancelled = input.excludeCancelled ?? true;
  const onlyWithSeats = input.onlyWithSeats ?? false;

  const byMask = new Map<string, { mask: BitMask; classes: ClassRecord[] }>();
  let hadActiveClasses = false;

  for (const cls of input.course.classes) {
    if (allowedSet && !allowedSet.has(cls.id)) continue;
    if (excludeCancelled && cls.cancelled) continue;
    if (onlyWithSeats && cls.seatsOpen <= 0) continue;

    hadActiveClasses = true;
    if (hasConflict(cls.mask, blockedMask)) continue;

    const key = maskKey(cls.mask);
    let bucket = byMask.get(key);
    if (!bucket) {
      bucket = { mask: cls.mask, classes: [] };
      byMask.set(key, bucket);
    }
    bucket.classes.push(cls);
  }

  const groups: EquivalenceGroup[] = [];
  for (const bucket of byMask.values()) {
    bucket.classes.sort((a, b) => classRank(b) - classRank(a));
    groups.push({
      courseCode: input.course.code,
      mask: bucket.mask,
      primaryClass: bucket.classes[0],
      equivalentClasses: bucket.classes,
    });
  }

  return { groups, hadActiveClasses };
}

function scoreCombination(combo: ScheduleCombination, sortBy: SortMode): number {
  switch (sortBy) {
    case 'fewest_days':
      return combo.daysUsed * 1000 + combo.gaps * 25 - combo.openSeatScore;
    case 'fewest_gaps':
      return combo.gaps * 1000 + combo.daysUsed * 40 - combo.openSeatScore;
    case 'open_seats':
      return -combo.openSeatScore * 100 + combo.gaps * 20 + combo.daysUsed * 10;
    case 'balanced':
    default:
      return combo.gaps * 120 + combo.daysUsed * 70 - combo.openSeatScore * 12;
  }
}

function findPairwiseConflicts(prepared: PreparedCourse[]): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      const a = prepared[i];
      const b = prepared[j];
      let anyCompatible = false;
      for (const ga of a.groups) {
        for (const gb of b.groups) {
          if (!hasConflict(ga.mask, gb.mask)) {
            anyCompatible = true;
            break;
          }
        }
        if (anyCompatible) break;
      }
      if (!anyCompatible) {
        pairs.push([a.code, b.code]);
      }
    }
  }
  return pairs;
}

function buildConflictPreview(
  inputs: SolverCourseInput[],
  blockedMask: BitMask
): ConflictPreview | null {
  const candidates: { code: string; groups: EquivalenceGroup[] }[] = [];
  for (const item of inputs) {
    // Ignore blockedMask when generating the visual fallback so blocked clashes appear on the grid
    const { groups } = buildEquivalenceGroups(item, emptyMask());
    if (groups.length > 0) {
      candidates.push({ code: item.course.code, groups });
    }
  }
  if (candidates.length === 0) return null;

  // Place courses with fewest options first, picking the group with minimum bit overlap
  const order = [...candidates].sort((a, b) => a.groups.length - b.groups.length);
  const chosenByCode = new Map<string, EquivalenceGroup>();
  let occupied = emptyMask();

  for (const c of order) {
    let bestGroup = c.groups[0];
    let bestOverlap = Infinity;
    for (const g of c.groups) {
      const courseOverlap = countMaskBits([
        occupied[0] & g.mask[0],
        occupied[1] & g.mask[1],
        occupied[2] & g.mask[2],
      ]);
      const blockOverlap = countMaskBits([
        blockedMask[0] & g.mask[0],
        blockedMask[1] & g.mask[1],
        blockedMask[2] & g.mask[2],
      ]);
      const penalty = courseOverlap * 10 + blockOverlap * 5;
      if (penalty < bestOverlap) {
        bestOverlap = penalty;
        bestGroup = g;
      }
    }
    chosenByCode.set(c.code, bestGroup);
    occupied = mergeMasks(occupied, bestGroup.mask);
  }

  const placements: ConflictPlacement[] = [];
  for (const item of inputs) {
    const g = chosenByCode.get(item.course.code);
    if (g) {
      placements.push({
        courseCode: g.courseCode,
        primaryClass: g.primaryClass,
        equivalentClasses: g.equivalentClasses,
      });
    }
  }

  const conflictingSlotKeys: string[] = [];
  for (const d of UFSC_DAYS) {
    for (const s of UFSC_SLOTS) {
      let count = 0;
      for (const p of placements) {
        if (isSlotSet(p.primaryClass.mask, d.day, s.index)) count++;
      }
      const blockedHere = isSlotSet(blockedMask, d.day, s.index);
      if (count >= 2 || (count >= 1 && blockedHere)) {
        conflictingSlotKeys.push(`${d.day}:${s.index}`);
      }
    }
  }

  return { placements, conflictingSlotKeys };
}

export function solveSchedules(req: SolverRequest): SolverResponse {
  const start = performance.now();
  const maxResults = req.maxResults ?? 2000;
  const maxCountExplore = req.maxCountExplore ?? 50_000;

  if (req.courses.length === 0) {
    return {
      combinations: [],
      totalFound: 0,
      truncated: false,
      elapsedMs: performance.now() - start,
      diagnostic: null,
      conflictPreview: null,
    };
  }

  const prepared: PreparedCourse[] = [];
  const blockedConflicts: string[] = [];
  const noEligibleCourses: string[] = [];
  let totalHours = 0;

  for (const item of req.courses) {
    totalHours += item.course.hours;
    const { groups, hadActiveClasses } = buildEquivalenceGroups(item, req.blockedMask);
    if (groups.length === 0) {
      if (hadActiveClasses) {
        blockedConflicts.push(item.course.code);
      } else {
        noEligibleCourses.push(item.course.code);
      }
    }
    prepared.push({
      code: item.course.code,
      hours: item.course.hours,
      groups,
    });
  }

  if (blockedConflicts.length > 0 || noEligibleCourses.length > 0) {
    const reasons: string[] = [];
    if (blockedConflicts.length > 0) {
      reasons.push(`Bloqueio de horários incompatível com: ${blockedConflicts.join(', ')}`);
    }
    if (noEligibleCourses.length > 0) {
      reasons.push(`Sem turmas elegíveis (canceladas ou filtro de vagas): ${noEligibleCourses.join(', ')}`);
    }
    return {
      combinations: [],
      totalFound: 0,
      truncated: false,
      elapsedMs: performance.now() - start,
      diagnostic: {
        blockedConflicts,
        pairwiseConflicts: [],
        emptyReason: reasons.join(' · '),
      },
      conflictPreview: buildConflictPreview(req.courses, req.blockedMask),
    };
  }

  // Minimum Remaining Values (MRV): fail-first on courses with fewest schedule shapes
  const order = [...prepared].sort((a, b) => a.groups.length - b.groups.length);
  const courseOrderIndex = new Map<string, number>(req.courses.map((c, idx) => [c.course.code, idx]));

  const combinations: ScheduleCombination[] = [];
  const chosen: EquivalenceGroup[] = new Array(order.length);
  let totalFound = 0;
  let truncated = false;

  function dfs(depth: number, currentMask: BitMask): void {
    if (totalFound >= maxCountExplore) {
      truncated = true;
      return;
    }

    if (depth === order.length) {
      totalFound++;
      if (combinations.length < maxResults) {
        // Restore user-selected course ordering for stable display
        const orderedGroups: EquivalenceGroup[] = new Array(order.length);
        let openSeatScore = 0;
        let variantCount = 1;
        for (let i = 0; i < chosen.length; i++) {
          const g = chosen[i];
          const pos = courseOrderIndex.get(g.courseCode) ?? i;
          orderedGroups[pos] = g;
          if (g.primaryClass.seatsOpen > 0) openSeatScore++;
          variantCount *= g.equivalentClasses.length;
        }
        combinations.push({
          mask: currentMask,
          groups: orderedGroups,
          daysUsed: countDaysUsed(currentMask),
          gaps: countDailyGaps(currentMask),
          totalSlots: countMaskBits(currentMask),
          totalHours,
          openSeatScore,
          variantCount,
        });
      } else {
        truncated = true;
      }
      return;
    }

    const groups = order[depth].groups;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (!hasConflict(currentMask, g.mask)) {
        chosen[depth] = g;
        dfs(depth + 1, mergeMasks(currentMask, g.mask));
        if (totalFound >= maxCountExplore) {
          truncated = true;
          return;
        }
      }
    }
  }

  dfs(0, emptyMask());

  if (combinations.length === 0) {
    const pairwiseConflicts = findPairwiseConflicts(prepared);
    return {
      combinations: [],
      totalFound: 0,
      truncated: false,
      elapsedMs: performance.now() - start,
      diagnostic: {
        blockedConflicts: [],
        pairwiseConflicts,
        emptyReason:
          pairwiseConflicts.length > 0
            ? `Conflito direto entre disciplinas: ${pairwiseConflicts.map(([a, b]) => `${a} × ${b}`).join(', ')}`
            : 'Nenhuma combinação sem choque de horários foi encontrada para o conjunto selecionado.',
      },
      conflictPreview: buildConflictPreview(req.courses, req.blockedMask),
    };
  }

  combinations.sort((a, b) => scoreCombination(a, req.sortBy) - scoreCombination(b, req.sortBy));

  return {
    combinations,
    totalFound,
    truncated,
    elapsedMs: performance.now() - start,
    diagnostic: null,
    conflictPreview: null,
  };
}
