import { describe, expect, it } from 'vitest';
import {
  type ClassRecord,
  type CourseRecord,
  emptyMask,
  meetingsToMask,
  parseScheduleToken,
  setSlotInMask,
} from '../src/lib/schedule';
import { solveSchedules } from '../src/lib/solver';

function makeClass(
  id: string,
  tokens: string[],
  opts: Partial<ClassRecord> = {}
): ClassRecord {
  const meetings = tokens.map((t) => parseScheduleToken(t)!).filter(Boolean);
  return {
    id,
    seatsOffered: 40,
    seatsOccupied: 20,
    specialStudents: 0,
    seatsOpen: 20,
    waitlist: 0,
    cancelled: false,
    professors: ['Docente Teste'],
    meetings,
    mask: meetingsToMask(meetings),
    ...opts,
  };
}

function makeCourse(code: string, classes: ClassRecord[]): CourseRecord {
  return {
    code,
    department: code.slice(0, 3),
    name: `Disciplina ${code}`,
    hours: 72,
    classes,
  };
}

describe('Combinatorial Schedule Solver', () => {
  it('groups equivalent-mask classes and returns only conflict-free combinations', () => {
    const c1 = makeCourse('INE5401', [
      makeClass('01208A', ['2.0730-2 / CTC-201'], { seatsOpen: 5 }),
      makeClass('01208B', ['2.0730-2 / CTC-202'], { seatsOpen: 18 }),
      makeClass('01208C', ['3.0730-2 / CTC-203'], { seatsOpen: 10 }),
    ]);

    const c2 = makeCourse('MTM3100', [
      makeClass('01201', ['2.0730-2 / CFM-101']), // conflicts with 01208A/B
      makeClass('01202', ['4.0730-2 / CFM-102']),
    ]);

    const res = solveSchedules({
      courses: [{ course: c1 }, { course: c2 }],
      blockedMask: emptyMask(),
      sortBy: 'balanced',
    });

    // Equivalence groups for c1: 2 (Mon 0730 [A,B] and Tue 0730 [C]); c2: 2 => 4 pairs minus 1 conflict = 3
    expect(res.totalFound).toBe(3);
    expect(res.combinations).toHaveLength(3);
    expect(res.diagnostic).toBeNull();

    // Verify 01208A and 01208B are grouped together with highest-open-seats primary first
    const monGroupCombo = res.combinations.find(
      (c) => c.groups[0].primaryClass.id === '01208B'
    );
    expect(monGroupCombo).toBeDefined();
    expect(monGroupCombo!.groups[0].equivalentClasses.map((x) => x.id)).toEqual([
      '01208B',
      '01208A',
    ]);
  });

  it('prunes classes intersecting blockedMask and reports blocked conflict diagnostic', () => {
    const c1 = makeCourse('FSC5101', [makeClass('01201', ['2.0820-2'])]);
    const blocked = setSlotInMask(emptyMask(), 2, 1, true); // Mon 08:20

    const res = solveSchedules({
      courses: [{ course: c1 }],
      blockedMask: blocked,
      sortBy: 'balanced',
    });

    expect(res.totalFound).toBe(0);
    expect(res.diagnostic?.blockedConflicts).toEqual(['FSC5101']);
    expect(res.conflictPreview?.placements).toHaveLength(1);
    expect(res.conflictPreview?.conflictingSlotKeys).toEqual(['2:1']);
  });

  it('reports pairwise conflict diagnostic when two courses always collide', () => {
    const c1 = makeCourse('INE5410', [makeClass('04208', ['5.1330-2'])]);
    const c2 = makeCourse('INE5411', [makeClass('04208', ['5.1420-2'])]);

    const res = solveSchedules({
      courses: [{ course: c1 }, { course: c2 }],
      blockedMask: emptyMask(),
      sortBy: 'balanced',
    });

    expect(res.totalFound).toBe(0);
    expect(res.diagnostic?.pairwiseConflicts).toEqual([['INE5410', 'INE5411']]);
    expect(res.conflictPreview?.placements).toHaveLength(2);
    expect(res.conflictPreview?.conflictingSlotKeys).toEqual(['5:6']);
  });

  it('supports async/no-schedule courses without false conflicts', () => {
    const c1 = makeCourse('INE5453', [makeClass('09208', [])]);
    const c2 = makeCourse('INE5420', [makeClass('06208', ['3.1010-2'])]);

    const res = solveSchedules({
      courses: [{ course: c1 }, { course: c2 }],
      blockedMask: emptyMask(),
      sortBy: 'balanced',
    });

    expect(res.totalFound).toBe(1);
    expect(res.combinations[0].groups[0].mask).toEqual([0, 0, 0]);
  });

  it('ranks combinations according to fewest_days and fewest_gaps', () => {
    const c1 = makeCourse('DIS1001', [
      makeClass('01', ['2.0730-2']),
      makeClass('02', ['3.0730-2']),
    ]);
    const c2 = makeCourse('DIS1002', [
      makeClass('01', ['2.0910-2']), // same day as DIS1001-01, zero gap
      makeClass('02', ['2.1100-1']), // same day, 2 gaps (slots 2,3)
    ]);

    const fewestDays = solveSchedules({
      courses: [{ course: c1 }, { course: c2 }],
      blockedMask: emptyMask(),
      sortBy: 'fewest_days',
    });
    expect(fewestDays.combinations[0].daysUsed).toBe(1);
    expect(fewestDays.combinations[0].gaps).toBe(0);
  });
});
