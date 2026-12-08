import type {
  CourseCurriculum,
  CurriculumCourse,
  CurriculumCourseType,
} from '../src/lib/prerequisites';

interface ColumnOffsets {
  tipo: number;
  ha: number;
  aulas: number;
  equiv: number;
  prereq: number;
  conj: number;
  preCh: number;
}

function normalizeType(raw: string): CurriculumCourseType {
  const t = raw.trim();
  if (t === 'Ob' || t === 'Op' || t === 'Es' || t === 'Ex') return t;
  return 'Op';
}

function cleanSpaces(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function sliceCol(line: string, start: number, end: number): string {
  if (start < 0 || start >= line.length) return '';
  return cleanSpaces(line.slice(start, end === Infinity ? undefined : end));
}

function parseIntOrZero(s: string): number {
  const m = /\d+/.exec(s);
  return m ? Number.parseInt(m[0], 10) : 0;
}

function detectHeaderOffsets(line: string): ColumnOffsets | null {
  const idxTipo = line.indexOf('Tipo');
  const idxHa = line.indexOf('H/A');
  const idxAulas = line.indexOf('Aulas');
  const idxEquiv = line.indexOf('Equivalentes');
  const idxPrereq = line.indexOf('Pré-Requisito');
  const idxConj = line.indexOf('Conjunto');
  const idxPreCh = line.indexOf('Pré CH');

  if (idxTipo < 0 || idxHa < 0 || idxEquiv < 0 || idxPrereq < 0) {
    return null;
  }

  return {
    // Allow 1 char slack before column label because 2-digit numbers/codes occasionally nudge left
    tipo: Math.max(0, idxTipo - 1),
    ha: Math.max(0, idxHa - 2),
    aulas: idxAulas >= 0 ? Math.max(0, idxAulas - 2) : Math.max(0, idxHa + 5),
    equiv: Math.max(0, idxEquiv - 1),
    prereq: Math.max(0, idxPrereq - 1),
    conj: idxConj >= 0 ? Math.max(0, idxConj - 1) : idxPrereq + 20,
    preCh: idxPreCh >= 0 ? Math.max(0, idxPreCh - 2) : Infinity,
  };
}

const COURSE_ROW_RE = /^\s{1,12}([A-Z]{2,6}\d{3,5})\s+(.*)$/;
const PLACEHOLDER_ROW_RE = /^\s{1,12}-\s+Optativa/i;
const PHASE_RE = /^\s*Fase\s+(\d{1,2})\s*$/i;
const OPTATIVAS_RE = /^\s*Disciplinas\s+Optativas/i;
const FOOTER_RE = /^\s*\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}\s+SeTIC|^\s*Observações\s*$|^\s*Legenda:/i;

/**
 * Parses text extracted via `pdftotext -layout` from an official UFSC/CAGR curriculum PDF.
 */
export function parseCurriculumPdfText(
  text: string,
  fallbackCourseId = '',
  fallbackName = ''
): CourseCurriculum {
  const courseMatch = /Curso:\s*(\d+)\s*-\s*([^\n\r]+)/.exec(text);
  const currMatch = /Curr[íi]culo:\s*(\S+)/.exec(text);

  const courseId = courseMatch ? courseMatch[1].trim() : fallbackCourseId;
  const courseName = courseMatch ? cleanSpaces(courseMatch[2]) : fallbackName;
  const curriculumCode = currMatch ? currMatch[1].trim() : '';

  const pages = text.split('\f');
  const parsedList: CurriculumCourse[] = [];
  let currentPhase = 1;

  for (const page of pages) {
    const lines = page.split(/\r?\n/);
    let offsets: ColumnOffsets | null = null;
    let active: {
      course: CurriculumCourse;
      nameParts: string[];
      equivParts: string[];
      prereqParts: string[];
      conjParts: string[];
    } | null = null;

    const flushActive = () => {
      if (!active) return;
      active.course.name = cleanSpaces(active.nameParts.join(' '));
      active.course.equivalentsExpr = cleanSpaces(active.equivParts.join(' '));
      active.course.prereqExpr = cleanSpaces(active.prereqParts.join(' '));
      active.course.coreqExpr = cleanSpaces(active.conjParts.join(' '));
      parsedList.push(active.course);
      active = null;
    };

    for (const line of lines) {
      if (FOOTER_RE.test(line)) {
        flushActive();
        continue;
      }

      const phaseMatch = PHASE_RE.exec(line);
      if (phaseMatch) {
        flushActive();
        currentPhase = Number.parseInt(phaseMatch[1], 10);
        continue;
      }

      if (OPTATIVAS_RE.test(line)) {
        flushActive();
        currentPhase = 0;
        continue;
      }

      const maybeHeader = detectHeaderOffsets(line);
      if (maybeHeader) {
        flushActive();
        offsets = maybeHeader;
        continue;
      }

      if (!offsets) continue;

      if (!line.trim()) {
        flushActive();
        continue;
      }

      if (PLACEHOLDER_ROW_RE.test(line)) {
        flushActive();
        continue;
      }

      const rowMatch = COURSE_ROW_RE.exec(line);
      if (rowMatch) {
        flushActive();
        const code = rowMatch[1].trim();
        const codeEnd = line.indexOf(code) + code.length;
        const namePart = sliceCol(line, codeEnd, offsets.tipo);
        const typeStr = sliceCol(line, offsets.tipo, offsets.ha);
        const haStr = sliceCol(line, offsets.ha, offsets.aulas);
        const equivPart = sliceCol(line, offsets.equiv, offsets.prereq);
        const prereqPart = sliceCol(line, offsets.prereq, offsets.conj);
        const conjPart = sliceCol(line, offsets.conj, offsets.preCh);
        const preChStr =
          offsets.preCh < Infinity ? sliceCol(line, offsets.preCh, Infinity) : '';

        active = {
          course: {
            code,
            name: '',
            phase: currentPhase,
            type: normalizeType(typeStr),
            hours: parseIntOrZero(haStr),
            equivalentsExpr: '',
            prereqExpr: '',
            coreqExpr: '',
            minCompletedHours: parseIntOrZero(preChStr),
          },
          nameParts: namePart ? [namePart] : [],
          equivParts: equivPart ? [equivPart] : [],
          prereqParts: prereqPart ? [prereqPart] : [],
          conjParts: conjPart ? [conjPart] : [],
        };
        continue;
      }

      // Continuation line of active course row (name wrap and/or wrapped boolean expressions)
      if (active) {
        // Ementa paragraphs for the *next* course run continuously across the Tipo/HA/Aulas columns;
        // valid wrapped title/prereq/equiv continuation lines leave Tipo..Equiv completely blank.
        const crossesNumericCols = sliceCol(line, offsets.tipo, offsets.equiv);
        if (crossesNumericCols) {
          flushActive();
          continue;
        }

        const leadingSpaces = line.length - line.trimStart().length;
        const nameCont =
          leadingSpaces >= 10 && leadingSpaces < offsets.tipo - 5
            ? sliceCol(line, 0, offsets.tipo)
            : '';
        const equivCont = sliceCol(line, offsets.equiv, offsets.prereq);
        const prereqCont = sliceCol(line, offsets.prereq, offsets.conj);
        const conjCont = sliceCol(line, offsets.conj, offsets.preCh);

        if (nameCont) active.nameParts.push(nameCont);
        if (equivCont) active.equivParts.push(equivCont);
        if (prereqCont) active.prereqParts.push(prereqCont);
        if (conjCont) active.conjParts.push(conjCont);
      }
    }

    flushActive();
  }

  // Deduplicate by course code, preferring numbered phase / mandatory entry
  const byCode = new Map<string, CurriculumCourse>();
  for (const item of parsedList) {
    const existing = byCode.get(item.code);
    if (!existing) {
      byCode.set(item.code, item);
    } else if (existing.phase === 0 && item.phase > 0) {
      byCode.set(item.code, item);
    }
  }

  const courses = Array.from(byCode.values()).sort((a, b) => {
    const pa = a.phase === 0 ? 999 : a.phase;
    const pb = b.phase === 0 ? 999 : b.phase;
    if (pa !== pb) return pa - pb;
    return a.code.localeCompare(b.code);
  });

  return {
    schemaVersion: 1,
    courseId,
    courseName,
    curriculumCode,
    generatedAt: new Date().toISOString(),
    courses,
  };
}
