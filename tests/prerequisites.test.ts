import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCurriculumPdfText } from '../pipeline/curriculum-parser';
import {
  evaluateCurriculumEligibility,
  evaluatePrereqExpr,
  expandCompletedWithEquivalents,
  parseBooleanExpr,
} from '../src/lib/prerequisites';

describe('UFSC Curriculum Parser & Boolean Prerequisite Evaluator', () => {
  it('evaluates eh (AND), ou (OR), and nested parentheses expressions', () => {
    const ast = parseBooleanExpr('(INE5801 eh INE5802) ou MTM3110');
    expect(ast).not.toBeNull();

    expect(evaluatePrereqExpr('(INE5801 eh INE5802) ou MTM3110', new Set(['INE5801'])).met).toBe(false);
    expect(evaluatePrereqExpr('(INE5801 eh INE5802) ou MTM3110', new Set(['INE5801', 'INE5802'])).met).toBe(true);
    expect(evaluatePrereqExpr('(INE5801 eh INE5802) ou MTM3110', new Set(['MTM3110'])).met).toBe(true);
  });

  it('parses real UFSC Ciência da Computação (208) PDF layout accurately', () => {
    const txt = readFileSync(resolve('tests/fixtures/cagr-curriculo-208.txt'), 'utf8');
    const curr = parseCurriculumPdfText(txt, '208', 'CIÊNCIAS DA COMPUTAÇÃO');

    expect(curr.courseId).toBe('208');
    expect(curr.courses.length).toBeGreaterThanOrEqual(45);

    const ine5801 = curr.courses.find((c) => c.code === 'INE5801');
    const ine5802 = curr.courses.find((c) => c.code === 'INE5802');
    const ine5803 = curr.courses.find((c) => c.code === 'INE5803');
    const ine5806 = curr.courses.find((c) => c.code === 'INE5806');
    const ine5808 = curr.courses.find((c) => c.code === 'INE5808');

    expect(ine5801).toMatchObject({ phase: 1, type: 'Ob', hours: 108 });
    expect(ine5802?.name).toBe('Introdução a Algoritmos e Programação Estruturada');
    expect(ine5802?.equivalentsExpr).toBe('');
    expect(ine5803?.name).toBe('Fundamentos da Matemática Discreta para Computação');
    expect(ine5803?.equivalentsExpr).toBe('INE5403');
    expect(ine5806).toMatchObject({ phase: 2, type: 'Ob', prereqExpr: 'INE5802' });
    expect(ine5808?.equivalentsExpr).toContain('INE5404');
    expect(ine5808?.prereqExpr).toBe('(INE5801 eh INE5802)');
  });

  it('parses multi-line prerequisites in Engenharia Civil (201) PDF accurately', () => {
    const txt = readFileSync(resolve('tests/fixtures/cagr-curriculo-201.txt'), 'utf8');
    const curr = parseCurriculumPdfText(txt, '201', 'ENGENHARIA CIVIL');

    const ecv2903 = curr.courses.find((c) => c.code === 'ECV2903');
    expect(ecv2903).toBeDefined();
    expect(ecv2903!.prereqExpr).toContain('ARQ5515');
    expect(ecv2903!.prereqExpr).toContain('ECV2803');
    expect(ecv2903!.prereqExpr).toContain('MTM3131');
  });

  it('expands completed courses via equivalents and computes eligibility', () => {
    const txt = readFileSync(resolve('tests/fixtures/cagr-curriculo-208.txt'), 'utf8');
    const curr = parseCurriculumPdfText(txt, '208');

    // Completing INE5801 + INE5802 should unlock INE5806, INE5807, INE5808
    const eligibility = evaluateCurriculumEligibility(curr, ['INE5801', 'INE5802']);
    expect(eligibility.get('INE5801')?.status).toBe('completed');
    expect(eligibility.get('INE5806')?.status).toBe('available');
    expect(eligibility.get('INE5808')?.status).toBe('available');

    // Completing equivalent INE5403 counts INE5803 as completed too
    const expanded = expandCompletedWithEquivalents(['INE5403'], curr);
    expect(expanded.has('INE5803')).toBe(true);
  });
});
