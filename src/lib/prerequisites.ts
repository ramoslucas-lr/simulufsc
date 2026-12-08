export type CurriculumCourseType = 'Ob' | 'Op' | 'Es' | 'Ex';

export interface CurriculumCourse {
  code: string;
  name: string;
  phase: number; // 1..N for recommended phase, 0 for Optativas/Extracurso without fixed phase
  type: CurriculumCourseType;
  hours: number;
  equivalentsExpr: string;
  prereqExpr: string;
  coreqExpr: string;
  minCompletedHours: number;
}

export interface CourseCurriculum {
  schemaVersion: 1;
  courseId: string;
  courseName: string;
  curriculumCode: string;
  generatedAt: string;
  courses: CurriculumCourse[];
}

export interface CurriculumIndexEntry {
  id: string;
  courseId: string;
  courseName: string;
  curriculumCode: string;
  campus?: string;
  file: string;
  totalCourses: number;
  requiredCount: number;
  maxPhase: number;
}

export interface CurriculumIndex {
  updatedAt: string;
  curricula: CurriculumIndexEntry[];
}

export type EligibilityStatus = 'completed' | 'available' | 'locked';

export interface CourseEligibility {
  code: string;
  status: EligibilityStatus;
  missingPrereqCodes: string[];
  missingHours: number;
}

export type ExprNode =
  | { kind: 'code'; code: string }
  | { kind: 'and'; children: ExprNode[] }
  | { kind: 'or'; children: ExprNode[] };

const COURSE_CODE_RE = /^[A-Z]{2,6}\d{3,5}$/;
const ANY_CODE_RE = /[A-Z]{2,6}\d{3,5}/g;

function tokenizeExpr(expr: string): string[] {
  const spaced = expr
    .replace(/\(/g, ' ( ')
    .replace(/\)/g, ' ) ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return [];
  return spaced.split(' ');
}

/**
 * Parses UFSC CAGR boolean expressions using `eh` (AND), `ou` (OR), and parentheses.
 * Precedence: parentheses > `eh` (AND) > `ou` (OR).
 */
export function parseBooleanExpr(expr: string): ExprNode | null {
  const tokens = tokenizeExpr(expr);
  if (tokens.length === 0) return null;

  let pos = 0;

  function peek(): string | undefined {
    return tokens[pos];
  }

  function consume(): string | undefined {
    return tokens[pos++];
  }

  function parseOr(): ExprNode | null {
    const first = parseAnd();
    if (!first) return null;
    const children: ExprNode[] = [first];
    while (peek()?.toLowerCase() === 'ou') {
      consume();
      const rhs = parseAnd();
      if (rhs) children.push(rhs);
    }
    return children.length === 1 ? children[0] : { kind: 'or', children };
  }

  function parseAnd(): ExprNode | null {
    const first = parsePrimary();
    if (!first) return null;
    const children: ExprNode[] = [first];
    while (peek()?.toLowerCase() === 'eh') {
      consume();
      const rhs = parsePrimary();
      if (rhs) children.push(rhs);
    }
    return children.length === 1 ? children[0] : { kind: 'and', children };
  }

  function parsePrimary(): ExprNode | null {
    const tok = peek();
    if (!tok) return null;
    if (tok === '(') {
      consume();
      const inner = parseOr();
      if (peek() === ')') consume();
      return inner;
    }
    if (tok === ')') {
      return null;
    }
    consume();
    const upper = tok.toUpperCase();
    if (COURSE_CODE_RE.test(upper)) {
      return { kind: 'code', code: upper };
    }
    // Skip unexpected junk tokens gracefully and continue
    return parsePrimary();
  }

  return parseOr();
}

export function extractExprCodes(expr: string): string[] {
  const matches = expr.toUpperCase().match(ANY_CODE_RE);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

function evalNode(
  node: ExprNode,
  satisfied: ReadonlySet<string>
): { met: boolean; missing: string[] } {
  if (node.kind === 'code') {
    return satisfied.has(node.code)
      ? { met: true, missing: [] }
      : { met: false, missing: [node.code] };
  }

  if (node.kind === 'and') {
    const missing: string[] = [];
    let met = true;
    for (const child of node.children) {
      const r = evalNode(child, satisfied);
      if (!r.met) {
        met = false;
        for (const m of r.missing) {
          if (!missing.includes(m)) missing.push(m);
        }
      }
    }
    return { met, missing };
  }

  // OR node: met if ANY branch is satisfied; otherwise collect minimal missing codes from first branch
  let bestMissing: string[] | null = null;
  for (const child of node.children) {
    const r = evalNode(child, satisfied);
    if (r.met) {
      return { met: true, missing: [] };
    }
    if (!bestMissing || r.missing.length < bestMissing.length) {
      bestMissing = r.missing;
    }
  }
  return { met: false, missing: bestMissing ?? [] };
}

export function evaluatePrereqExpr(
  expr: string,
  satisfiedCodes: ReadonlySet<string>
): { met: boolean; missing: string[] } {
  const trimmed = expr.trim();
  if (!trimmed) return { met: true, missing: [] };
  const ast = parseBooleanExpr(trimmed);
  if (!ast) return { met: true, missing: [] };
  return evalNode(ast, satisfiedCodes);
}

/**
 * Expands a student's completed course codes using curriculum equivalence rules:
 * - If the student passed a curriculum course `C`, all single codes listed in `C.equivalentsExpr`
 *   (or simple OR-separated equivalents) also count as satisfied for prerequisites.
 * - Conversely, if the student's completed set satisfies `C.equivalentsExpr`, then `C.code` itself is satisfied.
 */
export function expandCompletedWithEquivalents(
  completedCodes: Iterable<string>,
  curriculum: CourseCurriculum
): Set<string> {
  const satisfied = new Set<string>();
  for (const code of completedCodes) {
    if (code) satisfied.add(code.trim().toUpperCase());
  }

  let changed = true;
  let guard = 0;
  while (changed && guard < 4) {
    changed = false;
    guard++;
    for (const course of curriculum.courses) {
      if (!course.equivalentsExpr) continue;

      // 1. If equivalent expression is satisfied, mark course.code as satisfied
      if (!satisfied.has(course.code)) {
        const eqRes = evaluatePrereqExpr(course.equivalentsExpr, satisfied);
        if (eqRes.met) {
          satisfied.add(course.code);
          changed = true;
        }
      }

      // 2. If course.code is satisfied and equivalents is a single code or OR of single codes,
      // propagate back so prerequisites referencing an older/equivalent code are also unlocked.
      if (satisfied.has(course.code)) {
        const eqAst = parseBooleanExpr(course.equivalentsExpr);
        if (eqAst?.kind === 'code' && !satisfied.has(eqAst.code)) {
          satisfied.add(eqAst.code);
          changed = true;
        } else if (eqAst?.kind === 'or') {
          for (const child of eqAst.children) {
            if (child.kind === 'code' && !satisfied.has(child.code)) {
              satisfied.add(child.code);
              changed = true;
            }
          }
        }
      }
    }
  }

  return satisfied;
}

export function computeCompletedHours(
  satisfiedCodes: ReadonlySet<string>,
  curriculum: CourseCurriculum
): number {
  let total = 0;
  for (const c of curriculum.courses) {
    if (satisfiedCodes.has(c.code)) {
      total += c.hours;
    }
  }
  return total;
}

export function evaluateCurriculumEligibility(
  curriculum: CourseCurriculum,
  completedCodes: Iterable<string>
): Map<string, CourseEligibility> {
  const satisfied = expandCompletedWithEquivalents(completedCodes, curriculum);
  const completedHours = computeCompletedHours(satisfied, curriculum);
  const result = new Map<string, CourseEligibility>();

  for (const course of curriculum.courses) {
    if (satisfied.has(course.code)) {
      result.set(course.code, {
        code: course.code,
        status: 'completed',
        missingPrereqCodes: [],
        missingHours: 0,
      });
      continue;
    }

    const prereqRes = evaluatePrereqExpr(course.prereqExpr, satisfied);
    const missingHours = Math.max(0, course.minCompletedHours - completedHours);
    const met = prereqRes.met && missingHours === 0;

    result.set(course.code, {
      code: course.code,
      status: met ? 'available' : 'locked',
      missingPrereqCodes: prereqRes.missing,
      missingHours,
    });
  }

  return result;
}
