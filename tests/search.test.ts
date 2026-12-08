import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CatalogData } from '../src/lib/schedule';
import { SearchIndex } from '../src/lib/search';
import { validateCatalog } from '../pipeline/validate';

describe('SearchIndex and Pipeline Validator', () => {
  it('validates the live collected 20262-FLO catalog and supports accent-insensitive search', () => {
    const catalog = JSON.parse(
      readFileSync(resolve('public/data/20262-FLO.json'), 'utf8')
    ) as CatalogData;

    const validation = validateCatalog(catalog);
    expect(validation.valid).toBe(true);
    expect(validation.stats.courses).toBeGreaterThan(500);

    const index = new SearchIndex(catalog);
    const byAccents = index.search('estatistica');
    expect(byAccents.totalMatches).toBeGreaterThan(0);
    expect(byAccents.hits.some((h) => h.name.includes('Estatística'))).toBe(true);

    const byCode = index.search('INE5108');
    expect(byCode.hits[0].code).toBe('INE5108');

    const byProf = index.search('meire');
    expect(byProf.totalMatches).toBeGreaterThan(0);
  });

  it('rejects malformed catalogs in validator', () => {
    const bad: CatalogData = {
      schemaVersion: 1,
      semester: 'bad',
      campus: 'FLO',
      generatedAt: new Date().toISOString(),
      source: 'cagr-fixture',
      courses: [],
    };
    const res = validateCatalog(bad);
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });
});
