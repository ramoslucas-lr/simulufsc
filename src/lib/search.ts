import type { CatalogData, CourseRecord } from './schedule';

export interface SearchFilters {
  onlyWithSeats?: boolean;
  hideCancelled?: boolean;
  department?: string;
}

export interface SearchHit {
  code: string;
  department: string;
  name: string;
  hours: number;
  classCount: number;
  openClassCount: number;
  totalOpenSeats: number;
  professorsPreview: string;
}

export interface SearchResult {
  hits: SearchHit[];
  totalMatches: number;
}

interface IndexedCourse {
  course: CourseRecord;
  codeNorm: string;
  nameNorm: string;
  deptNorm: string;
  profNorm: string;
  roomNorm: string;
  searchable: string;
  openClassCount: number;
  activeClassCount: number;
  totalOpenSeats: number;
  professorsPreview: string;
}

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
const MULTI_SPACE_RE = /\s+/g;

export function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(COMBINING_MARKS_RE, '')
    .toLowerCase()
    .replace(MULTI_SPACE_RE, ' ')
    .trim();
}

function buildProfessorsPreview(course: CourseRecord): string {
  const unique = new Set<string>();
  for (const cls of course.classes) {
    for (const p of cls.professors) {
      if (p && p !== 'Professor A Contratar') {
        unique.add(p);
      }
      if (unique.size >= 3) break;
    }
    if (unique.size >= 3) break;
  }
  return Array.from(unique).join(', ');
}

export class SearchIndex {
  private readonly items: IndexedCourse[] = [];
  private readonly departments: string[] = [];

  constructor(catalog: CatalogData) {
    const deptSet = new Set<string>();
    for (const course of catalog.courses) {
      deptSet.add(course.department);
      const profSet = new Set<string>();
      const roomSet = new Set<string>();
      let openClassCount = 0;
      let activeClassCount = 0;
      let totalOpenSeats = 0;

      for (const cls of course.classes) {
        if (!cls.cancelled) activeClassCount++;
        if (!cls.cancelled && cls.seatsOpen > 0) {
          openClassCount++;
          totalOpenSeats += cls.seatsOpen;
        }
        for (const p of cls.professors) profSet.add(p);
        for (const m of cls.meetings) {
          if (m.room) roomSet.add(m.room);
        }
      }

      const codeNorm = normalizeText(course.code);
      const nameNorm = normalizeText(course.name);
      const deptNorm = normalizeText(course.department);
      const profNorm = normalizeText(Array.from(profSet).join(' '));
      const roomNorm = normalizeText(Array.from(roomSet).join(' '));

      this.items.push({
        course,
        codeNorm,
        nameNorm,
        deptNorm,
        profNorm,
        roomNorm,
        searchable: `${codeNorm} ${nameNorm} ${deptNorm} ${profNorm} ${roomNorm}`,
        openClassCount,
        activeClassCount,
        totalOpenSeats,
        professorsPreview: buildProfessorsPreview(course),
      });
    }

    this.departments = Array.from(deptSet).sort();
  }

  getDepartments(): string[] {
    return this.departments;
  }

  search(query: string, filters: SearchFilters = {}, limit = 50): SearchResult {
    const normQuery = normalizeText(query);
    const tokens = normQuery ? normQuery.split(' ') : [];
    const deptFilter = filters.department ? normalizeText(filters.department) : '';

    const scored: { item: IndexedCourse; score: number }[] = [];

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (deptFilter && item.deptNorm !== deptFilter) continue;
      if (filters.hideCancelled && item.activeClassCount === 0) continue;
      if (filters.onlyWithSeats && item.openClassCount === 0) continue;

      let matched = true;
      for (let t = 0; t < tokens.length; t++) {
        if (!item.searchable.includes(tokens[t])) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;

      let score = 0;
      if (tokens.length > 0) {
        const first = tokens[0];
        if (item.codeNorm === normQuery) score += 1000;
        else if (item.codeNorm.startsWith(first)) score += 600;
        else if (item.codeNorm.includes(first)) score += 350;

        if (item.nameNorm.startsWith(normQuery)) score += 250;
        else if (item.nameNorm.startsWith(first)) score += 150;
        else if (item.nameNorm.includes(first)) score += 80;

        if (item.profNorm.includes(first)) score += 40;
      } else {
        score = item.openClassCount > 0 ? 10 : 0;
      }

      scored.push({ item, score });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.course.code.localeCompare(b.item.course.code);
    });

    const totalMatches = scored.length;
    const cap = limit > 0 ? Math.min(limit, totalMatches) : totalMatches;
    const hits: SearchHit[] = new Array(cap);

    for (let i = 0; i < cap; i++) {
      const it = scored[i].item;
      hits[i] = {
        code: it.course.code,
        department: it.course.department,
        name: it.course.name,
        hours: it.course.hours,
        classCount: it.course.classes.length,
        openClassCount: it.openClassCount,
        totalOpenSeats: it.totalOpenSeats,
        professorsPreview: it.professorsPreview,
      };
    }

    return { hits, totalMatches };
  }
}
