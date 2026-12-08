import {
  type CatalogData,
  type ClassRecord,
  type CourseRecord,
  meetingsToMask,
  parseScheduleToken,
  UFSC_SLOTS,
} from '../../src/lib/schedule';

const SAMPLE_DEPTS = [
  'INE', 'MTM', 'FSC', 'EEL', 'EMC', 'ECV', 'EPS', 'ARQ', 'CAD', 'CNM',
  'DIR', 'MED', 'PSI', 'QMC', 'BIO', 'LLV', 'HST', 'FIL', 'ECO', 'ENS',
];

const SAMPLE_PROFS = [
  'Ana Paula Oliveira',
  'Bruno Henrique Costa',
  'Carlos Eduardo Santos',
  'Daniela Ferreira Lima',
  'Eduardo Augusto Souza',
  'Fernanda Beatriz Rocha',
  'Gustavo Almeida Pereira',
  'Helena Cristina Martins',
  'Igor Machado Ribeiro',
  'Juliana Moraes Carvalho',
];

/**
 * Deterministically generates a full UFSC/FLO-scale synthetic catalog (~1,500 courses, ~5,500 turmas)
 * modeled strictly after real CAGR structure for scale benchmarking.
 */
export function generateScaleCatalog(
  targetCourses = 1500,
  targetClasses = 5500
): CatalogData {
  const courses: CourseRecord[] = [];
  let classTotal = 0;

  for (let i = 0; i < targetCourses; i++) {
    const dept = SAMPLE_DEPTS[i % SAMPLE_DEPTS.length];
    const num = 5100 + Math.floor(i / SAMPLE_DEPTS.length) * 3 + (i % 7);
    const code = `${dept}${num}`;
    const remainingCourses = targetCourses - i;
    const remainingClasses = targetClasses - classTotal;
    const avgNeeded = Math.max(1, Math.round(remainingClasses / remainingCourses));
    const count = i === targetCourses - 1 ? Math.max(1, remainingClasses) : Math.min(8, avgNeeded + (i % 3 === 0 ? 2 : 0));

    const classes: ClassRecord[] = [];
    for (let c = 0; c < count; c++) {
      classTotal++;
      const d1 = 2 + ((i + c) % 5);
      const d2 = 2 + ((i + c + 2) % 5);
      const slotIdx = (i * 3 + c * 2) % (UFSC_SLOTS.length - 2);
      const slotCode = UFSC_SLOTS[slotIdx].code;
      const t1 = `${d1}.${slotCode}-2 / CTC-${100 + ((i + c) % 40)}`;
      const t2 = `${d2}.${slotCode}-2 / CTC-${100 + ((i + c + 1) % 40)}`;
      const meetings = [parseScheduleToken(t1)!, parseScheduleToken(t2)!];

      const offered = 35 + ((c * 5) % 25);
      const occupied = (i + c * 7) % (offered + 1);
      const open = offered - occupied;

      classes.push({
        id: `0${1 + (i % 9)}20${c}`,
        seatsOffered: offered,
        seatsOccupied: occupied,
        specialStudents: 0,
        seatsOpen: open,
        waitlist: open === 0 ? (i + c) % 8 : 0,
        cancelled: (i + c) % 37 === 0,
        professors: [SAMPLE_PROFS[(i + c) % SAMPLE_PROFS.length]],
        meetings,
        mask: meetingsToMask(meetings),
      });
    }

    courses.push({
      code,
      department: dept,
      name: `Disciplina Experimental ${dept} ${i + 1}`,
      hours: 72,
      classes,
    });
  }

  return {
    schemaVersion: 1,
    semester: '20262',
    campus: 'FLO',
    generatedAt: '2026-12-07T00:00:00.000Z',
    source: 'cagr-fixture',
    courses,
  };
}
