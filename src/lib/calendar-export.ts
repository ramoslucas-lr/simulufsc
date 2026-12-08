import { UFSC_DAYS, UFSC_SLOTS } from './schedule';
import type { EquivalenceGroup } from './solver';

export interface AcademicTermDates {
  startDate: string;
  endDate: string;
  sourceLabel: string;
}

export const UFSC_ACADEMIC_TERMS: Record<string, AcademicTermDates> = {
  '20261': {
    startDate: '2026-03-09',
    endDate: '2026-07-15',
    sourceLabel: 'Calendário UFSC 2026/1 (Res. 214/2025/CUn)',
  },
  '20262': {
    startDate: '2026-08-10',
    endDate: '2026-12-12',
    sourceLabel: 'Calendário UFSC 2026/2 (Res. 214/2025/CUn)',
  },
  '20271': {
    startDate: '2027-03-01',
    endDate: '2027-07-09',
    sourceLabel: 'Calendário UFSC 2027/1 (Res. 233/2026/CUn)',
  },
  '20272': {
    startDate: '2027-08-02',
    endDate: '2027-12-11',
    sourceLabel: 'Calendário UFSC 2027/2 (Res. 233/2026/CUn)',
  },
};

export const GOOGLE_CALENDAR_IMPORT_URL =
  'https://calendar.google.com/calendar/u/0/r/settings/export';

const UFSC_TO_RRULE_DAY: Record<number, string> = {
  2: 'MO',
  3: 'TU',
  4: 'WE',
  5: 'TH',
  6: 'FR',
  7: 'SA',
};

export function getDefaultAcademicTerm(semester: string): AcademicTermDates {
  const known = UFSC_ACADEMIC_TERMS[semester];
  if (known) return known;

  const year = /^\d{4}/.exec(semester)?.[0] ?? String(new Date().getFullYear());
  const half = semester.slice(4) === '2' ? '2' : '1';
  if (half === '2') {
    return {
      startDate: `${year}-08-01`,
      endDate: `${year}-12-10`,
      sourceLabel: `Estimativa para ${year}/2 (ajuste conforme calendário UFSC)`,
    };
  }
  return {
    startDate: `${year}-03-01`,
    endDate: `${year}-07-10`,
    sourceLabel: `Estimativa para ${year}/1 (ajuste conforme calendário UFSC)`,
  };
}

function parseIsoUtcDate(isoDate: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) {
    throw new Error(`Data inválida: ${isoDate}`);
  }
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatCompactUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * Returns the first date (`YYYYMMDD`) on or after `startIsoDate` matching UFSC weekday (`2=Seg..7=Sáb`).
 */
export function firstOccurrenceCompactDate(startIsoDate: string, ufscDay: number): string {
  const start = parseIsoUtcDate(startIsoDate);
  const targetJsDay = Math.max(1, Math.min(6, ufscDay - 1));
  const delta = (targetJsDay - start.getUTCDay() + 7) % 7;
  const first = new Date(start.getTime() + delta * 86_400_000);
  return formatCompactUtcDate(first);
}

/**
 * Converts inclusive local `YYYY-MM-DD` end date (America/Sao_Paulo, UTC-3) into UTC `UNTIL`
 * at 23:59:59 local time (= 02:59:59Z next UTC day) so evening classes on the final day are included.
 */
export function toUntilUtc(endIsoDate: string): string {
  const end = parseIsoUtcDate(endIsoDate);
  const nextUtcDay = new Date(end.getTime() + 86_400_000);
  return `${formatCompactUtcDate(nextUtcDay)}T025959Z`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatSlotCompactTime(hhmmColon: string): string {
  return `${hhmmColon.replace(':', '')}00`;
}

function formatDtStampUtc(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

export interface ScheduleExportParams {
  semester: string;
  groups: EquivalenceGroup[];
  courseNames: Map<string, string>;
  startDate: string;
  endDate: string;
  now?: Date;
}

export function buildScheduleIcs({
  semester,
  groups,
  courseNames,
  startDate,
  endDate,
  now = new Date(),
}: ScheduleExportParams): string {
  const dtStamp = formatDtStampUtc(now);
  const untilUtc = toUntilUtc(endDate);
  const semesterFormatted =
    semester.length === 5 ? `${semester.slice(0, 4)}/${semester.slice(4)}` : semester;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//simulufsc//Simulador de Grade Horaria UFSC//PT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`Grade UFSC ${semesterFormatted}`)}`,
    'X-WR-TIMEZONE:America/Sao_Paulo',
    'BEGIN:VTIMEZONE',
    'TZID:America/Sao_Paulo',
    'X-LIC-LOCATION:America/Sao_Paulo',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:-0300',
    'TZOFFSETTO:-0300',
    'TZNAME:-03',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  for (const group of groups) {
    const cls = group.primaryClass;
    const courseName = courseNames.get(group.courseCode) ?? group.courseCode;
    const profText = cls.professors.length > 0 ? cls.professors.join(', ') : 'A definir';

    for (let idx = 0; idx < cls.meetings.length; idx++) {
      const m = cls.meetings[idx];
      const byDay = UFSC_TO_RRULE_DAY[m.day];
      const startSlot = UFSC_SLOTS[m.slotIndex];
      const endSlot = UFSC_SLOTS[Math.min(UFSC_SLOTS.length - 1, m.slotIndex + m.duration - 1)];
      if (!byDay || !startSlot || !endSlot) continue;

      const firstDate = firstOccurrenceCompactDate(startDate, m.day);
      const summary = `${group.courseCode} — ${courseName} (T${cls.id})`;
      const description = [
        `Disciplina: ${group.courseCode} - ${courseName}`,
        `Turma: ${cls.id}`,
        `Docente: ${profText}`,
        `Gerado por simulufsc (${semesterFormatted})`,
      ].join('\n');

      lines.push(
        'BEGIN:VEVENT',
        `UID:${semester}-${group.courseCode}-${cls.id}-${idx}-${firstDate}@simulufsc`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;TZID=America/Sao_Paulo:${firstDate}T${formatSlotCompactTime(startSlot.start)}`,
        `DTEND;TZID=America/Sao_Paulo:${firstDate}T${formatSlotCompactTime(endSlot.end)}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${untilUtc}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${escapeIcsText(description)}`
      );

      if (m.room) {
        lines.push(`LOCATION:${escapeIcsText(m.room)}`);
      }
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR', '');
  return lines.join('\r\n');
}

export interface CalendarMeetingLink {
  key: string;
  courseCode: string;
  courseName: string;
  classId: string;
  summaryLabel: string;
  room: string;
  url: string;
}

export function buildGoogleCalendarLinks({
  semester,
  groups,
  courseNames,
  startDate,
  endDate,
}: ScheduleExportParams): CalendarMeetingLink[] {
  const untilUtc = toUntilUtc(endDate);
  const semesterFormatted =
    semester.length === 5 ? `${semester.slice(0, 4)}/${semester.slice(4)}` : semester;
  const links: CalendarMeetingLink[] = [];

  for (const group of groups) {
    const cls = group.primaryClass;
    const courseName = courseNames.get(group.courseCode) ?? group.courseCode;
    const profText = cls.professors.length > 0 ? cls.professors.join(', ') : 'A definir';

    const groupedByTimeAndRoom = new Map<
      string,
      { days: number[]; slotIndex: number; duration: number; room: string }
    >();

    for (const m of cls.meetings) {
      if (!UFSC_TO_RRULE_DAY[m.day] || !UFSC_SLOTS[m.slotIndex]) continue;
      const bucketKey = `${m.slotIndex}:${m.duration}:${m.room}`;
      let entry = groupedByTimeAndRoom.get(bucketKey);
      if (!entry) {
        entry = { days: [], slotIndex: m.slotIndex, duration: m.duration, room: m.room };
        groupedByTimeAndRoom.set(bucketKey, entry);
      }
      if (!entry.days.includes(m.day)) {
        entry.days.push(m.day);
      }
    }

    for (const [bucketKey, bucket] of groupedByTimeAndRoom) {
      const startSlot = UFSC_SLOTS[bucket.slotIndex];
      const endSlot =
        UFSC_SLOTS[Math.min(UFSC_SLOTS.length - 1, bucket.slotIndex + bucket.duration - 1)];
      if (!startSlot || !endSlot) continue;

      const sortedDays = [...bucket.days].sort((a, b) => a - b);
      const firstDate = sortedDays
        .map((d) => firstOccurrenceCompactDate(startDate, d))
        .sort()[0];
      const byDayList = sortedDays.map((d) => UFSC_TO_RRULE_DAY[d]).join(',');

      const dayShortList = sortedDays
        .map((d) => UFSC_DAYS.find((item) => item.day === d)?.short ?? String(d))
        .join('/');

      const url = new URL('https://calendar.google.com/calendar/render');
      url.searchParams.set('action', 'TEMPLATE');
      url.searchParams.set('text', `${group.courseCode} — ${courseName} (T${cls.id})`);
      url.searchParams.set(
        'dates',
        `${firstDate}T${formatSlotCompactTime(startSlot.start)}/${firstDate}T${formatSlotCompactTime(endSlot.end)}`
      );
      url.searchParams.set('ctz', 'America/Sao_Paulo');
      url.searchParams.set('recur', `RRULE:FREQ=WEEKLY;BYDAY=${byDayList};UNTIL=${untilUtc}`);
      if (bucket.room) {
        url.searchParams.set('location', bucket.room);
      }
      url.searchParams.set(
        'details',
        `Turma: ${cls.id} | Docente: ${profText} | Semestre: ${semesterFormatted}`
      );

      links.push({
        key: `${group.courseCode}-${cls.id}-${bucketKey}`,
        courseCode: group.courseCode,
        courseName,
        classId: cls.id,
        summaryLabel: `${dayShortList} ${startSlot.start}–${endSlot.end}`,
        room: bucket.room,
        url: url.toString(),
      });
    }
  }

  return links;
}
