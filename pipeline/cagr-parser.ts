import {
  type BitMask,
  type CampusCode,
  type CatalogData,
  type ClassRecord,
  type CourseRecord,
  type Meeting,
  meetingsToMask,
  parseScheduleToken,
} from '../src/lib/schedule';

export interface CagrOption {
  value: string;
  label: string;
}

export interface CagrInitialMetadata {
  viewState: string;
  formAction: string;
  semesters: string[];
  campuses: CagrOption[];
  departments: CagrOption[];
}

export interface RawCagrRow {
  rowNumber: number;
  courseCode: string;
  classId: string;
  name: string;
  cancelled: boolean;
  targetCourse?: string;
  hours: number;
  seatsOffered: number;
  seatsOccupied: number;
  specialStudents: number;
  seatsOpen: number;
  waitlist: number;
  meetings: Meeting[];
  mask: BitMask;
  professors: string[];
}

export interface ParsedSearchPage {
  totalResults: number;
  viewState: string | null;
  rows: RawCagrRow[];
  warnings: string[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  aacute: 'á',
  Aacute: 'Á',
  agrave: 'à',
  Agrave: 'À',
  acirc: 'â',
  Acirc: 'Â',
  atilde: 'ã',
  Atilde: 'Ã',
  auml: 'ä',
  Auml: 'Ä',
  eacute: 'é',
  Eacute: 'É',
  egrave: 'è',
  Egrave: 'È',
  ecirc: 'ê',
  Ecirc: 'Ê',
  euml: 'ë',
  Euml: 'Ë',
  iacute: 'í',
  Iacute: 'Í',
  igrave: 'ì',
  Igrave: 'Ì',
  icirc: 'î',
  Icirc: 'Î',
  iuml: 'ï',
  Iuml: 'Ï',
  oacute: 'ó',
  Oacute: 'Ó',
  ograve: 'ò',
  Ograve: 'Ò',
  ocirc: 'ô',
  Ocirc: 'Ô',
  otilde: 'õ',
  Otilde: 'Õ',
  ouml: 'ö',
  Ouml: 'Ö',
  uacute: 'ú',
  Uacute: 'Ú',
  ugrave: 'ù',
  Ugrave: 'Ù',
  ucirc: 'û',
  Ucirc: 'Û',
  uuml: 'ü',
  Uuml: 'Ü',
  ccedil: 'ç',
  Ccedil: 'Ç',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
  ordm: 'º',
  ordf: 'ª',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const cp = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
    }
    if (entity.startsWith('#')) {
      const cp = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
    }
    return NAMED_ENTITIES[entity] ?? full;
  });
}

function stripTagsAndClean(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSelectOptions(html: string, selectId: string): CagrOption[] {
  const escaped = selectId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const selectRe = new RegExp(`<select[^>]*id=["']${escaped}["'][^>]*>([\\s\\S]*?)</select>`, 'i');
  const m = selectRe.exec(html);
  if (!m) return [];

  const options: CagrOption[] = [];
  const optRe = /<option[^>]*value=["']([^"']*)["'][^>]*>([\s\S]*?)<\/option>/gi;
  let om: RegExpExecArray | null;
  while ((om = optRe.exec(m[1])) !== null) {
    options.push({
      value: decodeHtmlEntities(om[1]).trim(),
      label: stripTagsAndClean(om[2]),
    });
  }
  return options;
}

export function parseInitialMetadata(html: string): CagrInitialMetadata {
  const vsMatch = /name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/i.exec(html);
  const formMatch = /<form[^>]*id=["']formBusca["'][^>]*action=["']([^"']+)["']/i.exec(html);

  const semesterOpts = extractSelectOptions(html, 'formBusca:selectSemestre')
    .map((o) => o.value)
    .filter((v) => /^20\d\d[1234]$/.test(v));

  const campuses = extractSelectOptions(html, 'formBusca:selectCampus');
  const departments = extractSelectOptions(html, 'formBusca:selectDepartamento').filter(
    (o) => o.value !== ''
  );

  if (!vsMatch || !formMatch) {
    throw new Error('Estrutura esperada do formulário CAGR (formBusca / ViewState) não encontrada.');
  }

  return {
    viewState: decodeHtmlEntities(vsMatch[1]),
    formAction: decodeHtmlEntities(formMatch[1]),
    semesters: Array.from(new Set(semesterOpts)),
    campuses,
    departments,
  };
}

export function parseNameCell(rawHtml: string): {
  name: string;
  cancelled: boolean;
  targetCourse?: string;
} {
  const lines = rawHtml
    .split(/<br\s*\/?>/i)
    .map((part) => stripTagsAndClean(part))
    .filter(Boolean);

  let cancelled = false;
  let targetCourse: string | undefined;
  const nameParts: string[] = [];

  for (const line of lines) {
    if (/^\[Cancelada\]$/i.test(line)) {
      cancelled = true;
      continue;
    }
    if (line.startsWith('*')) {
      const cleanedTarget = line.slice(1).trim();
      targetCourse = targetCourse ? `${targetCourse}; ${cleanedTarget}` : cleanedTarget;
      continue;
    }
    let cleanPart = line;
    if (/\[Cancelada\]/i.test(cleanPart)) {
      cancelled = true;
      cleanPart = cleanPart.replace(/\[Cancelada\]/gi, '').trim();
    }
    if (cleanPart) nameParts.push(cleanPart);
  }

  return {
    name: nameParts.join(' '),
    cancelled,
    targetCourse,
  };
}

export function parseHorariosCell(rawHtml: string): {
  meetings: Meeting[];
  mask: BitMask;
  warnings: string[];
} {
  const lines = rawHtml
    .split(/<br\s*\/?>/i)
    .map((part) => stripTagsAndClean(part))
    .filter(Boolean);

  const meetings: Meeting[] = [];
  const warnings: string[] = [];

  for (const line of lines) {
    const meeting = parseScheduleToken(line);
    if (meeting) {
      meetings.push(meeting);
    } else {
      warnings.push(`Horário não reconhecido: "${line}"`);
    }
  }

  return {
    meetings,
    mask: meetingsToMask(meetings),
    warnings,
  };
}

export function parseProfessorsCell(rawHtml: string): string[] {
  const lines = rawHtml
    .split(/<br\s*\/?>/i)
    .map((part) => stripTagsAndClean(part))
    .filter(Boolean);

  return Array.from(new Set(lines));
}

function parseIntOrZero(text: string): number {
  const cleaned = text.replace(/[^\d-]/g, '');
  if (!cleaned) return 0;
  const parsed = Number.parseInt(cleaned, 10);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function parseOpenSeats(text: string): number {
  if (/lotada/i.test(text)) return 0;
  return parseIntOrZero(text);
}

export function parseSearchResponse(xmlOrHtml: string): ParsedSearchPage {
  const warnings: string[] = [];
  const countMatch = /font-weight:\s*bold[^>]*>(\d+)<\/span>\s*resultados foram encontrados/i.exec(
    xmlOrHtml
  );
  const totalResults = countMatch ? Number.parseInt(countMatch[1], 10) : 0;

  const vsMatch = /name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/i.exec(
    xmlOrHtml
  );
  const viewState = vsMatch ? decodeHtmlEntities(vsMatch[1]) : null;

  const tableMatch =
    /<table[^>]*id=["']formBusca:dataTable["'][^>]*>[\s\S]*?<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(
      xmlOrHtml
    );

  if (!tableMatch) {
    return { totalResults, viewState, rows: [], warnings };
  }

  const rows: RawCagrRow[] = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;

  while ((trMatch = trRe.exec(tableMatch[1])) !== null) {
    const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    const cells: string[] = [];
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRe.exec(trMatch[1])) !== null) {
      cells.push(tdMatch[1]);
    }
    if (cells.length < 14) continue;

    const courseCode = stripTagsAndClean(cells[3]);
    const classId = stripTagsAndClean(cells[4]);
    if (!courseCode || !classId) continue;

    const { name, cancelled, targetCourse } = parseNameCell(cells[5]);
    const horarios = parseHorariosCell(cells[12]);
    if (horarios.warnings.length > 0) {
      for (const w of horarios.warnings) {
        warnings.push(`${courseCode}/${classId}: ${w}`);
      }
    }

    rows.push({
      rowNumber: parseIntOrZero(stripTagsAndClean(cells[0])),
      courseCode,
      classId,
      name,
      cancelled,
      targetCourse,
      hours: parseIntOrZero(stripTagsAndClean(cells[6])),
      seatsOffered: parseIntOrZero(stripTagsAndClean(cells[7])),
      seatsOccupied: parseIntOrZero(stripTagsAndClean(cells[8])),
      specialStudents: parseIntOrZero(stripTagsAndClean(cells[9])),
      seatsOpen: parseOpenSeats(stripTagsAndClean(cells[10])),
      waitlist: parseIntOrZero(stripTagsAndClean(cells[11])),
      meetings: horarios.meetings,
      mask: horarios.mask,
      professors: parseProfessorsCell(cells[13]),
    });
  }

  return {
    totalResults,
    viewState,
    rows,
    warnings,
  };
}

export function extractDepartment(courseCode: string): string {
  const m = /^([A-Z]{2,5})\d/.exec(courseCode.trim().toUpperCase());
  return m ? m[1] : courseCode.slice(0, 3).toUpperCase();
}

export function groupRowsToCatalog(
  rows: readonly RawCagrRow[],
  meta: {
    semester: string;
    campus: CampusCode;
    source: 'cagr-live' | 'cagr-fixture';
    generatedAt?: string;
    partialDepartments?: string[];
  }
): CatalogData {
  const byCourse = new Map<string, { course: CourseRecord; seenClasses: Map<string, ClassRecord> }>();

  for (const row of rows) {
    let entry = byCourse.get(row.courseCode);
    if (!entry) {
      entry = {
        course: {
          code: row.courseCode,
          department: extractDepartment(row.courseCode),
          name: row.name,
          hours: row.hours,
          classes: [],
        },
        seenClasses: new Map(),
      };
      byCourse.set(row.courseCode, entry);
    }

    // Prefer non-empty name if first row happened to be blank
    if (!entry.course.name && row.name) {
      entry.course.name = row.name;
    }

    const cls: ClassRecord = {
      id: row.classId,
      seatsOffered: row.seatsOffered,
      seatsOccupied: row.seatsOccupied,
      specialStudents: row.specialStudents,
      seatsOpen: row.seatsOpen,
      waitlist: row.waitlist,
      cancelled: row.cancelled,
      ...(row.targetCourse ? { targetCourse: row.targetCourse } : {}),
      professors: row.professors,
      meetings: row.meetings,
      mask: row.mask,
    };

    entry.seenClasses.set(cls.id, cls);
  }

  const courses: CourseRecord[] = [];
  for (const entry of byCourse.values()) {
    entry.course.classes = Array.from(entry.seenClasses.values()).sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    courses.push(entry.course);
  }

  courses.sort((a, b) => a.code.localeCompare(b.code));

  return {
    schemaVersion: 1,
    semester: meta.semester,
    campus: meta.campus,
    generatedAt: meta.generatedAt ?? new Date().toISOString(),
    source: meta.source,
    ...(meta.partialDepartments && meta.partialDepartments.length > 0
      ? { partialDepartments: [...meta.partialDepartments].sort() }
      : {}),
    courses,
  };
}
