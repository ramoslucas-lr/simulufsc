import type { CatalogData } from '../src/lib/schedule';

export interface ValidationReport {
  valid: boolean;
  errors: string[];
  stats: {
    courses: number;
    classes: number;
    cancelled: number;
    withSchedule: number;
  };
}

function isValidBitWord(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 0x0fffffff
  );
}

export function validateCatalog(catalog: CatalogData): ValidationReport {
  const errors: string[] = [];
  let classes = 0;
  let cancelled = 0;
  let withSchedule = 0;

  if (catalog.schemaVersion !== 1) {
    errors.push(`schemaVersion inválido: ${String(catalog.schemaVersion)}`);
  }
  if (!/^20\d\d[1234]$/.test(catalog.semester)) {
    errors.push(`Semestre inválido: ${catalog.semester}`);
  }
  if (!Array.isArray(catalog.courses) || catalog.courses.length === 0) {
    errors.push('Catálogo não pode estar vazio (0 disciplinas).');
  }

  const seenCourses = new Set<string>();

  for (const course of catalog.courses ?? []) {
    if (!course.code || !course.name) {
      errors.push(`Disciplina com código ou nome vazio: ${JSON.stringify(course.code)}`);
      continue;
    }
    if (seenCourses.has(course.code)) {
      errors.push(`Código de disciplina duplicado: ${course.code}`);
    }
    seenCourses.add(course.code);

    if (!Array.isArray(course.classes) || course.classes.length === 0) {
      errors.push(`Disciplina ${course.code} sem turmas.`);
      continue;
    }

    const seenClasses = new Set<string>();
    for (const cls of course.classes) {
      classes++;
      if (!cls.id) {
        errors.push(`Turma sem identificador em ${course.code}`);
        continue;
      }
      if (seenClasses.has(cls.id)) {
        errors.push(`Turma duplicada ${course.code}/${cls.id}`);
      }
      seenClasses.add(cls.id);

      if (cls.cancelled) cancelled++;
      if (cls.meetings.length > 0) withSchedule++;

      if (
        cls.seatsOffered < 0 ||
        cls.seatsOccupied < 0 ||
        cls.seatsOpen < 0 ||
        cls.waitlist < 0
      ) {
        errors.push(`Contagem negativa de vagas em ${course.code}/${cls.id}`);
      }

      if (
        !Array.isArray(cls.mask) ||
        cls.mask.length !== 3 ||
        !isValidBitWord(cls.mask[0]) ||
        !isValidBitWord(cls.mask[1]) ||
        !isValidBitWord(cls.mask[2])
      ) {
        errors.push(`Bitmask inválida em ${course.code}/${cls.id}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      courses: catalog.courses?.length ?? 0,
      classes,
      cancelled,
      withSchedule,
    },
  };
}
