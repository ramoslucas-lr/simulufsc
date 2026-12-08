import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { CurriculumIndex, CurriculumIndexEntry } from '../src/lib/prerequisites';
import { parseInitialMetadata } from './cagr-parser';
import { parseCurriculumPdfText } from './curriculum-parser';

const execFileAsync = promisify(execFile);

const CAGR_INDEX_URL =
  'https://cagr.sistemas.ufsc.br/modules/comunidade/cadastroTurmas/index.xhtml';
const CAGR_TREE_URL = 'https://cagr.sistemas.ufsc.br/arvore.xhtml';
const CAGR_CURRICULUM_URL = 'https://cagr.sistemas.ufsc.br/relatorios/curriculoCurso';
const USER_AGENT = 'simulufsc-curriculum-sync/1.0 (+https://simulufsc.site)';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface CurriculumTarget {
  courseId: string;
  curriculumCode: string;
  campus: string;
  fallbackName: string;
}

function extractCourseListFromHtml(html: string): { id: string; name: string }[] {
  const m =
    /<select[^>]*id=["']formBusca:selectCursosGraduacao["'][^>]*>([\s\S]*?)<\/select>/i.exec(
      html
    );
  if (!m) return [];

  const list: { id: string; name: string }[] = [];
  const optRe = /<option[^>]*value=["']([^"']+)["'][^>]*>([\s\S]*?)<\/option>/gi;
  let om: RegExpExecArray | null;
  while ((om = optRe.exec(m[1])) !== null) {
    const id = om[1].trim();
    const name = om[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (id && id !== '0') {
      list.push({ id, name });
    }
  }
  return list;
}

async function discoverCurriculaFromTree(delayMs: number): Promise<CurriculumTarget[]> {
  const targets = new Map<string, CurriculumTarget>();

  const res = await fetch(`${CAGR_TREE_URL}?treeid=30`, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao acessar árvore de currículos`);
  }
  const cookies =
    res.headers.getSetCookie?.().map((c) => c.split(';')[0]).join('; ') || '';
  const html = await res.text();
  let vs =
    /name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/.exec(html)?.[1] ?? '';

  const campuses = [
    ...html.matchAll(/id=["'](form:arvore:arvore[^":]+)::lazyTreeNode:text["'][^>]*>([^<]+)/g),
  ].map((m) => ({
    id: m[1],
    label: m[2]
      .trim()
      .replace(/^Campus Universit[áa]rio\s*/i, '')
      .replace(/^\((.+)\)$/, '$1')
      .trim(),
  }));

  if (campuses.length === 0 || !vs) {
    throw new Error('Estrutura inesperada na árvore de currículos do CAGR');
  }

  const expandedState: Record<string, string> = {};

  for (const camp of campuses) {
    expandedState[`${camp.id}::lazyTreeNodeNodeExpanded`] = 'true';
    const campBody = new URLSearchParams({
      AJAXREQUEST: 'form:j_id80',
      form: 'form',
      ...expandedState,
      'javax.faces.ViewState': vs,
      [`${camp.id}::j_id84`]: `${camp.id}::j_id84`,
      treeid: '30',
    });

    const campRes = await fetch(CAGR_TREE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: cookies,
        'User-Agent': USER_AGENT,
      },
      body: campBody.toString(),
    });
    if (!campRes.ok) continue;
    const campHtml = await campRes.text();
    vs =
      /name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/.exec(campHtml)?.[1] ||
      vs;

    const courseNodes = [
      ...campHtml.matchAll(/id=["'](form:arvore:[^"]+?)::lazyTreeNode:text["'][^>]*>([^<]+)/g),
    ]
      .map((m) => ({ id: m[1], label: m[2].replace(/\s+/g, ' ').trim() }))
      .filter((n) => n.id !== camp.id && n.id.startsWith(`${camp.id}:`));

    for (const courseNode of courseNodes) {
      expandedState[`${courseNode.id}::lazyTreeNodeNodeExpanded`] = 'true';
      const courseBody = new URLSearchParams({
        AJAXREQUEST: 'form:j_id80',
        form: 'form',
        ...expandedState,
        'javax.faces.ViewState': vs,
        [`${courseNode.id}::j_id84`]: `${courseNode.id}::j_id84`,
        treeid: '30',
      });

      const courseRes = await fetch(CAGR_TREE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: cookies,
          'User-Agent': USER_AGENT,
        },
        body: courseBody.toString(),
      });
      if (courseRes.ok) {
        const courseHtml = await courseRes.text();
        vs =
          /name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/.exec(
            courseHtml
          )?.[1] || vs;

        for (const m of courseHtml.matchAll(
          /curriculoCurso\?curso=(\d+)(?:&amp;|&)curriculo=([^"'&<\s]+)/g
        )) {
          const courseId = m[1].trim();
          const curriculumCode = m[2].trim();
          const key = `${courseId}-${curriculumCode}`;
          if (!targets.has(key)) {
            targets.set(key, {
              courseId,
              curriculumCode,
              campus: camp.label,
              fallbackName: courseNode.label,
            });
          }
        }
      }

      if (delayMs > 0) {
        await sleep(Math.min(delayMs, 80));
      }
    }
  }

  return Array.from(targets.values());
}

async function fetchPdfBuffer(
  courseId: string,
  curriculumCode?: string,
  retries = 2
): Promise<Buffer | null> {
  const qs = curriculumCode
    ? `curso=${encodeURIComponent(courseId)}&curriculo=${encodeURIComponent(curriculumCode)}`
    : `curso=${encodeURIComponent(courseId)}`;
  const url = `${CAGR_CURRICULUM_URL}?${qs}`;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
      });
      if (!res.ok) {
        if (attempt < retries && res.status >= 500) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        return null;
      }
      const ctype = res.headers.get('content-type') ?? '';
      if (!ctype.includes('pdf')) {
        return null;
      }
      const ab = await res.arrayBuffer();
      return Buffer.from(ab);
    } catch {
      if (attempt < retries) {
        await sleep(500 * 2 ** attempt);
      }
    }
  }
  return null;
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const tmp = `${filePath}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data), 'utf8');
  await rename(tmp, filePath);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let limitIds: Set<string> | null = null;
  let delayMs = 100;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--course' && args[i + 1]) {
      limitIds = new Set(args[i + 1].split(',').map((s) => s.trim()));
      i++;
    } else if (args[i] === '--delay-ms' && args[i + 1]) {
      delayMs = Math.max(50, Number.parseInt(args[i + 1], 10) || 100);
      i++;
    }
  }

  let html = '';
  try {
    const res = await fetch(CAGR_INDEX_URL, { headers: { 'User-Agent': USER_AGENT } });
    if (res.ok) html = await res.text();
  } catch {
    // Fallback to local fixture if offline
  }
  if (!html) {
    html = await readFile(resolve('tests/fixtures/cagr-real-index.html'), 'utf8');
  }

  parseInitialMetadata(html);
  const dropdownCourses = extractCourseListFromHtml(html);

  let targets: CurriculumTarget[] = [];
  try {
    console.log('Consultando árvore oficial de currículos do CAGR (arvore.xhtml?treeid=30)...');
    targets = await discoverCurriculaFromTree(delayMs);
    console.log(`Encontrados ${targets.length} currículos ativos na árvore oficial.`);
  } catch (err) {
    console.warn('Falha ao consultar treeid=30, usando lista de graduação padrão:', err);
  }

  const coveredCourseIds = new Set(targets.map((t) => t.courseId));
  for (const c of dropdownCourses) {
    if (!coveredCourseIds.has(c.id)) {
      targets.push({
        courseId: c.id,
        curriculumCode: '',
        campus: '',
        fallbackName: c.name,
      });
    }
  }

  if (limitIds) {
    targets = targets.filter((t) => limitIds!.has(t.courseId));
  }

  const outDir = resolve('public/data/curricula');
  await mkdir(outDir, { recursive: true });

  const tmpPdfPath = `/tmp/simulufsc-curr-${process.pid}.pdf`;
  const entries: CurriculumIndexEntry[] = [];

  console.log(`Baixando e analisando ${targets.length} currículos oficiais da UFSC...`);

  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    const pdfBuf = await fetchPdfBuffer(item.courseId, item.curriculumCode || undefined);
    if (!pdfBuf || pdfBuf.length < 500) {
      await sleep(delayMs);
      continue;
    }

    await writeFile(tmpPdfPath, pdfBuf);
    const { stdout } = await execFileAsync('pdftotext', ['-layout', tmpPdfPath, '-'], {
      maxBuffer: 10 * 1024 * 1024,
    });

    const parsed = parseCurriculumPdfText(stdout, item.courseId, item.fallbackName);
    if (parsed.courses.length === 0) {
      await sleep(delayMs);
      continue;
    }

    const currCode = parsed.curriculumCode || item.curriculumCode || 'atual';
    const id = `${parsed.courseId}-${currCode}`;
    const fileName = `${id}.json`;

    await atomicWriteJson(join(outDir, fileName), parsed);

    const requiredCount = parsed.courses.filter((c) => c.type === 'Ob').length;
    const maxPhase = parsed.courses.reduce((m, c) => (c.phase > m ? c.phase : m), 0);

    entries.push({
      id,
      courseId: parsed.courseId,
      courseName: parsed.courseName || item.fallbackName,
      curriculumCode: currCode,
      campus: item.campus || undefined,
      file: `/data/curricula/${fileName}`,
      totalCourses: parsed.courses.length,
      requiredCount,
      maxPhase,
    });

    process.stdout.write(
      `\r  [${i + 1}/${targets.length}] ${id.padEnd(12)} ${parsed.courseName.slice(0, 32).padEnd(32)} (${parsed.courses.length} disc)`
    );
    await sleep(delayMs);
  }

  await rm(tmpPdfPath, { force: true }).catch(() => {});
  process.stdout.write('\n');

  const byCourse = new Map<string, CurriculumIndexEntry[]>();
  for (const e of entries) {
    const list = byCourse.get(e.courseId) ?? [];
    list.push(e);
    byCourse.set(e.courseId, list);
  }

  const finalEntries: CurriculumIndexEntry[] = [];
  for (const list of byCourse.values()) {
    list.sort((a, b) => b.curriculumCode.localeCompare(a.curriculumCode, 'pt-BR'));
    const complete = list.filter((x) => x.totalCourses >= 15);
    const best =
      complete.length > 0
        ? complete[0]
        : list.slice().sort((a, b) => b.totalCourses - a.totalCourses)[0];
    finalEntries.push(best);
  }

  finalEntries.sort((a, b) => a.courseName.localeCompare(b.courseName, 'pt-BR'));

  const finalFiles = new Set<string>(['index.json', ...finalEntries.map((e) => `${e.id}.json`)]);
  if (!limitIds) {
    const existing = await readdir(outDir);
    for (const f of existing) {
      if (f.endsWith('.json') && !finalFiles.has(f)) {
        await rm(join(outDir, f), { force: true }).catch(() => {});
      }
    }
  }

  const index: CurriculumIndex = {
    updatedAt: new Date().toISOString(),
    curricula: finalEntries,
  };
  await atomicWriteJson(join(outDir, 'index.json'), index);
  console.log(`Concluído! ${finalEntries.length} currículos (último completo por curso) gravados em ${outDir}`);
}

main().catch((err) => {
  console.error('Erro na coleta de currículos:', err);
  process.exit(1);
});
