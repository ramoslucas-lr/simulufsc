import {
  type CagrInitialMetadata,
  parseInitialMetadata,
  parseSearchResponse,
  type RawCagrRow,
} from './cagr-parser';

const CAGR_INDEX_URL =
  'https://cagr.sistemas.ufsc.br/modules/comunidade/cadastroTurmas/index.xhtml';
const CAGR_ORIGIN = 'https://cagr.sistemas.ufsc.br';
const USER_AGENT = 'simulufsc-collector/1.0 (+https://simulufsc.site; polite-scheduled-sync)';

export interface CollectQueryOptions {
  semester: string;
  campusCagrId: string;
  department?: string;
  delayMs?: number;
  maxPages?: number;
  onPage?: (info: { page: number; totalPages: number; rowsSoFar: number; totalExpected: number }) => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function updateCookieJar(jar: Map<string, string>, headers: Headers): void {
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const cookies = typeof getSetCookie === 'function' ? getSetCookie.call(headers) : [];
  if (cookies.length === 0) {
    const raw = headers.get('set-cookie');
    if (raw) cookies.push(raw);
  }
  for (const item of cookies) {
    const firstPart = item.split(';')[0];
    const eq = firstPart.indexOf('=');
    if (eq > 0) {
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      jar.set(name, val);
    }
  }
}

function serializeCookies(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 3
): Promise<Response> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= retries) {
    try {
      const res = await fetch(url, init);
      if (res.status >= 500 && attempt < retries) {
        await sleep(600 * 2 ** attempt);
        attempt++;
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} em ${url}`);
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt >= retries) break;
      await sleep(600 * 2 ** attempt);
      attempt++;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export class PoliteCagrClient {
  private readonly cookies = new Map<string, string>();
  private meta: CagrInitialMetadata | null = null;
  private viewState = 'j_id1';

  async initSession(): Promise<CagrInitialMetadata> {
    const res = await fetchWithRetry(CAGR_INDEX_URL, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    updateCookieJar(this.cookies, res.headers);
    const html = await res.text();
    const meta = parseInitialMetadata(html);
    this.meta = meta;
    this.viewState = meta.viewState;
    return meta;
  }

  private getPostUrl(): string {
    if (!this.meta) throw new Error('Sessão não inicializada.');
    return this.meta.formAction.startsWith('http')
      ? this.meta.formAction
      : `${CAGR_ORIGIN}${this.meta.formAction}`;
  }

  private buildBaseParams(semester: string, campusCagrId: string, department = ''): URLSearchParams {
    const p = new URLSearchParams();
    p.set('AJAXREQUEST', '_viewRoot');
    p.set('formBusca', 'formBusca');
    p.set('formBusca:selectSemestre', semester);
    p.set('formBusca:selectDepartamento', department);
    p.set('formBusca:selectCampus', campusCagrId);
    p.set('formBusca:selectCursosGraduacao', '0');
    p.set('formBusca:codigoDisciplina', '');
    p.set('formBusca:j_id98_selection', '');
    p.set('formBusca:filterDisciplina', '');
    p.set('formBusca:j_id102', '');
    p.set('formBusca:j_id106_selection', '');
    p.set('formBusca:filterProfessor', '');
    p.set('formBusca:selectDiaSemana', '0');
    p.set('formBusca:selectHorarioSemana', '');
    p.set('javax.faces.ViewState', this.viewState);
    p.set('AJAX:EVENTS_COUNT', '1');
    return p;
  }

  private async postAjax(params: URLSearchParams): Promise<string> {
    const res = await fetchWithRetry(this.getPostUrl(), {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Cookie: serializeCookies(this.cookies),
        Referer: CAGR_INDEX_URL,
      },
      body: params.toString(),
    });
    updateCookieJar(this.cookies, res.headers);
    const body = await res.text();
    return body;
  }

  async collectAllPages(opts: CollectQueryOptions): Promise<{
    rows: RawCagrRow[];
    totalReported: number;
    warnings: string[];
  }> {
    if (!this.meta) {
      await this.initSession();
    }

    const delayMs = opts.delayMs ?? 400;
    const dept = opts.department ?? '';

    const searchParams = this.buildBaseParams(opts.semester, opts.campusCagrId, dept);
    searchParams.set('formBusca:j_id119', 'formBusca:j_id119');
    searchParams.set('isoladas', '');

    const firstXml = await this.postAjax(searchParams);
    const firstPage = parseSearchResponse(firstXml);
    if (firstPage.viewState) this.viewState = firstPage.viewState;

    const allRows: RawCagrRow[] = [...firstPage.rows];
    const allWarnings: string[] = [...firstPage.warnings];

    const totalReported = firstPage.totalResults;
    const pageSize = 50;
    const totalPages = Math.max(1, Math.ceil(totalReported / pageSize));
    const pageLimit = opts.maxPages ? Math.min(totalPages, opts.maxPages) : totalPages;

    opts.onPage?.({
      page: 1,
      totalPages,
      rowsSoFar: allRows.length,
      totalExpected: totalReported,
    });

    for (let page = 2; page <= pageLimit; page++) {
      const jitter = Math.floor(Math.random() * 80);
      await sleep(delayMs + jitter);

      const pageParams = this.buildBaseParams(opts.semester, opts.campusCagrId, dept);
      pageParams.set('formBusca:dataScroller1', String(page));
      pageParams.set('ajaxSingle', 'formBusca:dataScroller1');

      const pageXml = await this.postAjax(pageParams);
      const parsed = parseSearchResponse(pageXml);
      if (parsed.viewState) this.viewState = parsed.viewState;

      allRows.push(...parsed.rows);
      allWarnings.push(...parsed.warnings);

      opts.onPage?.({
        page,
        totalPages,
        rowsSoFar: allRows.length,
        totalExpected: totalReported,
      });

      if (parsed.rows.length === 0) break;
    }

    return {
      rows: allRows,
      totalReported,
      warnings: allWarnings,
    };
  }
}
