export type CampusCode = 'FLO' | 'JOI' | 'CBS' | 'ARA' | 'BLN' | 'EAD';

export interface CampusInfo {
  code: CampusCode;
  cagrId: string;
  name: string;
  shortLabel: string;
}

export const CAMPUSES: readonly CampusInfo[] = [
  { code: 'FLO', cagrId: '1', name: 'Florianópolis', shortLabel: 'UFSC/FLO' },
  { code: 'JOI', cagrId: '2', name: 'Joinville', shortLabel: 'UFSC/JOI' },
  { code: 'CBS', cagrId: '3', name: 'Curitibanos', shortLabel: 'UFSC/CBS' },
  { code: 'ARA', cagrId: '4', name: 'Araranguá', shortLabel: 'UFSC/ARA' },
  { code: 'BLN', cagrId: '5', name: 'Blumenau', shortLabel: 'UFSC/BLN' },
  { code: 'EAD', cagrId: '0', name: 'Ensino a Distância', shortLabel: 'UFSC/EaD' },
] as const;

export interface DayInfo {
  day: 2 | 3 | 4 | 5 | 6 | 7;
  index: number;
  short: string;
  label: string;
}

export const UFSC_DAYS: readonly DayInfo[] = [
  { day: 2, index: 0, short: 'Seg', label: 'Segunda-feira' },
  { day: 3, index: 1, short: 'Ter', label: 'Terça-feira' },
  { day: 4, index: 2, short: 'Qua', label: 'Quarta-feira' },
  { day: 5, index: 3, short: 'Qui', label: 'Quinta-feira' },
  { day: 6, index: 4, short: 'Sex', label: 'Sexta-feira' },
  { day: 7, index: 5, short: 'Sáb', label: 'Sábado' },
] as const;

export type ShiftName = 'matutino' | 'vespertino' | 'noturno';

export interface TimeSlotInfo {
  index: number;
  code: string;
  start: string;
  end: string;
  shift: ShiftName;
}

export const UFSC_SLOTS: readonly TimeSlotInfo[] = [
  { index: 0, code: '0730', start: '07:30', end: '08:20', shift: 'matutino' },
  { index: 1, code: '0820', start: '08:20', end: '09:10', shift: 'matutino' },
  { index: 2, code: '0910', start: '09:10', end: '10:00', shift: 'matutino' },
  { index: 3, code: '1010', start: '10:10', end: '11:00', shift: 'matutino' },
  { index: 4, code: '1100', start: '11:00', end: '11:50', shift: 'matutino' },
  { index: 5, code: '1330', start: '13:30', end: '14:20', shift: 'vespertino' },
  { index: 6, code: '1420', start: '14:20', end: '15:10', shift: 'vespertino' },
  { index: 7, code: '1510', start: '15:10', end: '16:00', shift: 'vespertino' },
  { index: 8, code: '1620', start: '16:20', end: '17:10', shift: 'vespertino' },
  { index: 9, code: '1710', start: '17:10', end: '18:00', shift: 'vespertino' },
  { index: 10, code: '1830', start: '18:30', end: '19:20', shift: 'noturno' },
  { index: 11, code: '1920', start: '19:20', end: '20:10', shift: 'noturno' },
  { index: 12, code: '2020', start: '20:20', end: '21:10', shift: 'noturno' },
  { index: 13, code: '2110', start: '21:10', end: '22:00', shift: 'noturno' },
] as const;

export const SLOTS_PER_DAY = UFSC_SLOTS.length; // 14
export const TOTAL_WEEK_SLOTS = UFSC_DAYS.length * SLOTS_PER_DAY; // 84

const SLOT_INDEX_BY_CODE = new Map<string, number>(
  UFSC_SLOTS.map((slot) => [slot.code, slot.index])
);

/**
 * 84-bit weekly schedule bitmask packed into three 28-bit positive JS SMI integers.
 * Word 0: bits 0..27 (Seg 0..13, Ter 0..13)
 * Word 1: bits 28..55 (Qua 0..13, Qui 0..13)
 * Word 2: bits 56..83 (Sex 0..13, Sáb 0..13)
 */
export type BitMask = [number, number, number];

export interface Meeting {
  day: number; // 2..7
  slotIndex: number; // 0..13
  duration: number; // >= 1
  room: string;
  raw: string;
}

export interface ClassRecord {
  id: string;
  seatsOffered: number;
  seatsOccupied: number;
  specialStudents: number;
  seatsOpen: number;
  waitlist: number;
  cancelled: boolean;
  targetCourse?: string;
  professors: string[];
  meetings: Meeting[];
  mask: BitMask;
}

export interface CourseRecord {
  code: string;
  department: string;
  name: string;
  hours: number;
  classes: ClassRecord[];
}

export interface CatalogData {
  schemaVersion: 1;
  semester: string;
  campus: CampusCode;
  generatedAt: string;
  source: 'cagr-live' | 'cagr-fixture';
  partialDepartments?: string[];
  courses: CourseRecord[];
}

export interface CatalogManifestEntry {
  semester: string;
  campus: CampusCode;
  file: string;
  generatedAt: string;
  source: 'cagr-live' | 'cagr-fixture';
  courseCount: number;
  classCount: number;
  partialDepartments?: string[];
}

export interface CatalogManifest {
  updatedAt: string;
  datasets: CatalogManifestEntry[];
}

export function emptyMask(): BitMask {
  return [0, 0, 0];
}

export function cloneMask(mask: BitMask): BitMask {
  return [mask[0], mask[1], mask[2]];
}

export function isEmptyMask(mask: BitMask): boolean {
  return (mask[0] | mask[1] | mask[2]) === 0;
}

export function masksEqual(a: BitMask, b: BitMask): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function maskKey(mask: BitMask): string {
  return `${mask[0]}:${mask[1]}:${mask[2]}`;
}

export function slotToBit(day: number, slotIndex: number): { word: 0 | 1 | 2; bit: number } {
  const dayIdx = day - 2;
  if (dayIdx < 0 || dayIdx >= UFSC_DAYS.length) {
    throw new RangeError(`Dia UFSC inválido: ${day}`);
  }
  if (slotIndex < 0 || slotIndex >= SLOTS_PER_DAY) {
    throw new RangeError(`Índice de horário inválido: ${slotIndex}`);
  }
  const linear = dayIdx * SLOTS_PER_DAY + slotIndex;
  const word = Math.floor(linear / 28) as 0 | 1 | 2;
  const bit = 1 << (linear % 28);
  return { word, bit };
}

export function isSlotSet(mask: BitMask, day: number, slotIndex: number): boolean {
  const { word, bit } = slotToBit(day, slotIndex);
  return (mask[word] & bit) !== 0;
}

export function setSlotInMask(mask: BitMask, day: number, slotIndex: number, value: boolean): BitMask {
  const next = cloneMask(mask);
  const { word, bit } = slotToBit(day, slotIndex);
  if (value) {
    next[word] |= bit;
  } else {
    next[word] &= ~bit;
  }
  return next;
}

export function toggleSlotInMask(mask: BitMask, day: number, slotIndex: number): BitMask {
  const next = cloneMask(mask);
  const { word, bit } = slotToBit(day, slotIndex);
  next[word] ^= bit;
  return next;
}

export function hasConflict(a: BitMask, b: BitMask): boolean {
  return ((a[0] & b[0]) | (a[1] & b[1]) | (a[2] & b[2])) !== 0;
}

export function mergeMasks(a: BitMask, b: BitMask): BitMask {
  return [a[0] | b[0], a[1] | b[1], a[2] | b[2]];
}

const SCHEDULE_TOKEN_RE = /^([2-7])\.(\d{4})-(\d+)(?:\s*\/\s*(.*))?$/;

/**
 * Parses a single CAGR meeting token such as "3.0820-2 / CED-LBPREV" or "4.1620-3".
 */
export function parseScheduleToken(token: string): Meeting | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const match = SCHEDULE_TOKEN_RE.exec(trimmed);
  if (!match) return null;

  const day = Number(match[1]);
  const timeCode = match[2];
  const duration = Number(match[3]);
  const room = (match[4] ?? '').trim();

  const slotIndex = SLOT_INDEX_BY_CODE.get(timeCode);
  if (slotIndex === undefined || !Number.isInteger(duration) || duration <= 0) {
    return null;
  }

  return {
    day,
    slotIndex,
    duration,
    room,
    raw: trimmed,
  };
}

/**
 * Converts a list of meetings into an 84-bit schedule mask, clamping any spillover at day end.
 */
export function meetingsToMask(meetings: readonly Meeting[]): BitMask {
  const mask = emptyMask();
  for (const m of meetings) {
    const end = Math.min(SLOTS_PER_DAY, m.slotIndex + m.duration);
    for (let s = m.slotIndex; s < end; s++) {
      const { word, bit } = slotToBit(m.day, s);
      mask[word] |= bit;
    }
  }
  return mask;
}

function popcount28(n: number): number {
  let x = n & 0x0fffffff;
  let c = 0;
  while (x !== 0) {
    x &= x - 1;
    c++;
  }
  return c;
}

export function countMaskBits(mask: BitMask): number {
  return popcount28(mask[0]) + popcount28(mask[1]) + popcount28(mask[2]);
}

function getDayMask14(mask: BitMask, dayIndex: number): number {
  const word = Math.floor(dayIndex / 2);
  const shift = (dayIndex % 2) * 14;
  return (mask[word] >>> shift) & 0x3fff;
}

export function countDaysUsed(mask: BitMask): number {
  let days = 0;
  for (let d = 0; d < UFSC_DAYS.length; d++) {
    if (getDayMask14(mask, d) !== 0) days++;
  }
  return days;
}

/**
 * Counts empty slots strictly between the first and last class of each day.
 * Natural lunch gap (slot 4 -> 5 transition when both morning and afternoon exist) is discounted by 1
 * only when slot 4 is not occupied and slot 5 is occupied across the midday boundary? No: slot 4 ends 11:50
 * and slot 5 starts 13:30 (lunch is already outside the 14 discrete indices), so any unset bit between
 * first and last occupied slot on a day represents a literal free class period ("janela").
 */
export function countDailyGaps(mask: BitMask): number {
  let gaps = 0;
  for (let d = 0; d < UFSC_DAYS.length; d++) {
    const bits = getDayMask14(mask, d);
    if (bits === 0) continue;

    let first = -1;
    let last = -1;
    let occupied = 0;
    for (let s = 0; s < SLOTS_PER_DAY; s++) {
      if ((bits & (1 << s)) !== 0) {
        if (first === -1) first = s;
        last = s;
        occupied++;
      }
    }
    if (last > first) {
      gaps += last - first + 1 - occupied;
    }
  }
  return gaps;
}

export function maskHasSaturday(mask: BitMask): boolean {
  return getDayMask14(mask, 5) !== 0;
}

export function formatTimeRange(slotIndex: number, duration: number): string {
  const startSlot = UFSC_SLOTS[slotIndex];
  const endSlotIdx = Math.min(SLOTS_PER_DAY - 1, slotIndex + Math.max(1, duration) - 1);
  const endSlot = UFSC_SLOTS[endSlotIdx];
  if (!startSlot || !endSlot) return '';
  return `${startSlot.start}–${endSlot.end}`;
}
