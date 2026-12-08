import type { BitMask, CatalogData, CourseRecord } from '../lib/schedule';
import { type SearchFilters, SearchIndex, type SearchResult } from '../lib/search';
import { solveSchedules, type SolverResponse, type SortMode } from '../lib/solver';

export interface WorkerCourseSelection {
  code: string;
  enabledClassIds?: string[];
  excludeCancelled?: boolean;
  onlyWithSeats?: boolean;
}

export type WorkerInboundMessage =
  | {
      type: 'LOAD_CATALOG';
      requestId: number;
      catalog: CatalogData;
    }
  | {
      type: 'SEARCH';
      requestId: number;
      query: string;
      filters: SearchFilters;
      limit?: number;
    }
  | {
      type: 'SOLVE';
      requestId: number;
      selections: WorkerCourseSelection[];
      blockedMask: BitMask;
      sortBy: SortMode;
    };

export type WorkerOutboundMessage =
  | {
      type: 'CATALOG_READY';
      requestId: number;
      departments: string[];
      courseCount: number;
      classCount: number;
    }
  | {
      type: 'SEARCH_RESULT';
      requestId: number;
      result: SearchResult;
    }
  | {
      type: 'SOLVE_RESULT';
      requestId: number;
      response: SolverResponse;
    }
  | {
      type: 'WORKER_ERROR';
      requestId: number;
      message: string;
    };

let activeCatalog: CatalogData | null = null;
let courseMap = new Map<string, CourseRecord>();
let searchIndex: SearchIndex | null = null;

self.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;

  try {
    if (msg.type === 'LOAD_CATALOG') {
      activeCatalog = msg.catalog;
      courseMap = new Map(activeCatalog.courses.map((c) => [c.code, c]));
      searchIndex = new SearchIndex(activeCatalog);
      let classCount = 0;
      for (const c of activeCatalog.courses) classCount += c.classes.length;

      const reply: WorkerOutboundMessage = {
        type: 'CATALOG_READY',
        requestId: msg.requestId,
        departments: searchIndex.getDepartments(),
        courseCount: activeCatalog.courses.length,
        classCount,
      };
      self.postMessage(reply);
      return;
    }

    if (msg.type === 'SEARCH') {
      const result: SearchResult = searchIndex
        ? searchIndex.search(msg.query, msg.filters, msg.limit ?? 50)
        : { hits: [], totalMatches: 0 };

      const reply: WorkerOutboundMessage = {
        type: 'SEARCH_RESULT',
        requestId: msg.requestId,
        result,
      };
      self.postMessage(reply);
      return;
    }

    if (msg.type === 'SOLVE') {
      const courses = [];
      for (const sel of msg.selections) {
        const course = courseMap.get(sel.code);
        if (course) {
          courses.push({
            course,
            enabledClassIds: sel.enabledClassIds,
            excludeCancelled: sel.excludeCancelled,
            onlyWithSeats: sel.onlyWithSeats,
          });
        }
      }

      const response = solveSchedules({
        courses,
        blockedMask: msg.blockedMask,
        sortBy: msg.sortBy,
      });

      const reply: WorkerOutboundMessage = {
        type: 'SOLVE_RESULT',
        requestId: msg.requestId,
        response,
      };
      self.postMessage(reply);
    }
  } catch (err) {
    const reply: WorkerOutboundMessage = {
      type: 'WORKER_ERROR',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : 'Erro desconhecido no worker.',
    };
    self.postMessage(reply);
  }
};
