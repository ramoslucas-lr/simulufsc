import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decodeHtmlEntities,
  groupRowsToCatalog,
  parseHorariosCell,
  parseInitialMetadata,
  parseNameCell,
  parseProfessorsCell,
  parseSearchResponse,
} from '../pipeline/cagr-parser';

describe('CAGR HTML/XML Parser (Clean-Room + Fixtures Reais)', () => {
  it('decodes Portuguese HTML entities and numeric entities', () => {
    expect(decodeHtmlEntities('Aten&ccedil;&atilde;o &agrave; Sa&uacute;de &#187; &amp; &#x41;')).toBe(
      'Atenção à Saúde » & A'
    );
  });

  it('parses real index.xhtml metadata (ViewState, campuses, semesters, departments)', () => {
    const html = readFileSync(resolve('tests/fixtures/cagr-real-index.html'), 'utf8');
    const meta = parseInitialMetadata(html);

    expect(meta.viewState).toBe('j_id1');
    expect(meta.formAction).toContain('/modules/comunidade/cadastroTurmas/index.xhtml');
    expect(meta.semesters).toContain('20262');
    expect(meta.semesters).toContain('20271');
    expect(meta.semesters).not.toContain('26261');
    expect(meta.campuses.map((c) => c.value)).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(meta.departments.some((d) => d.value === 'INE')).toBe(true);
  });

  it('parses real INE AJAX XML response accurately', () => {
    const xml = readFileSync(resolve('tests/fixtures/cagr-real-ine.xml'), 'utf8');
    const parsed = parseSearchResponse(xml);

    expect(parsed.totalResults).toBe(175);
    expect(parsed.rows.length).toBe(50);
    expect(parsed.warnings).toEqual([]);

    const first = parsed.rows[0];
    expect(first.courseCode).toBe('INE5108');
    expect(first.classId).toBe('03201');
    expect(first.name).toBe('Estatística e Probabilidade para Ciências Exatas');
    expect(first.targetCourse).toBe('ENGENHARIA CIVIL');
    expect(first.hours).toBe(54);
    expect(first.seatsOffered).toBe(45);
    expect(first.seatsOccupied).toBe(21);
    expect(first.seatsOpen).toBe(24);
    expect(first.cancelled).toBe(false);
    expect(first.professors).toEqual(['Meire Mezzomo']);
    expect(first.meetings).toHaveLength(1);
    expect(first.meetings[0]).toMatchObject({ day: 3, slotIndex: 7, duration: 3, room: 'CTC-CTC203' });

    // Row 2 has LOTADA and 2 professors
    const lotadaRow = parsed.rows[2];
    expect(lotadaRow.seatsOpen).toBe(0);
    expect(lotadaRow.professors).toEqual(['Vera do Carmo Comparsi de Vargas', 'André Wust Zibetti']);

    // Row 10 has waitlist (Pedidos sem vaga = 6) and multi-line schedules
    const waitRow = parsed.rows[10];
    expect(waitRow.courseCode).toBe('INE5113');
    expect(waitRow.waitlist).toBe(6);
    expect(waitRow.meetings).toHaveLength(2);
  });

  it('parses cancelled courses, multi-line names, and Lattes professor links', () => {
    const nameParsed = parseNameCell(
      'Gest&atilde;o da Qualidade <br /> [Cancelada] <br /> *FARM&Aacute;CIA'
    );
    expect(nameParsed).toEqual({
      name: 'Gestão da Qualidade',
      cancelled: true,
      targetCourse: 'FARMÁCIA',
    });

    const profs = parseProfessorsCell(
      '<a href="http://lattes.cnpq.br/123">Maria Silva</a><br />Professor A Contratar'
    );
    expect(profs).toEqual(['Maria Silva', 'Professor A Contratar']);
  });

  it('parses cross-shift schedules (4.1620-3) and empty schedules', () => {
    const cross = parseHorariosCell('4.1620-3 / CTC-CTC101 <br />');
    expect(cross.warnings).toEqual([]);
    expect(cross.meetings).toHaveLength(1);
    expect(cross.meetings[0]).toMatchObject({ day: 4, slotIndex: 8, duration: 3 });

    const empty = parseHorariosCell('   ');
    expect(empty.meetings).toEqual([]);
    expect(empty.mask).toEqual([0, 0, 0]);
  });

  it('groups real parsed rows into sorted CatalogData', () => {
    const xml = readFileSync(resolve('tests/fixtures/cagr-real-ine.xml'), 'utf8');
    const parsed = parseSearchResponse(xml);
    const catalog = groupRowsToCatalog(parsed.rows, {
      semester: '20262',
      campus: 'FLO',
      source: 'cagr-fixture',
    });

    expect(catalog.courses.length).toBeGreaterThan(5);
    expect(catalog.courses[0].code).toBe('INE5108');
    expect(catalog.courses[0].classes.length).toBeGreaterThanOrEqual(6);
  });
});
