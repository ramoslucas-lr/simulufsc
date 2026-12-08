import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  CAMPUSES,
  type CampusCode,
  type CatalogData,
  type CatalogManifest,
  type CatalogManifestEntry,
} from '../src/lib/schedule';
import { PoliteCagrClient } from './cagr-client';
import { groupRowsToCatalog, type RawCagrRow } from './cagr-parser';
import { validateCatalog } from './validate';

interface CliArgs {
  semesters: string[];
  campuses: CampusCode[];
  departments: string[];
  delayMs: number;
  maxPages?: number;
  outDir: string;
}

function parseArgs(argv: string[]): CliArgs {
  let semesters: string[] = ['20262'];
  let campuses: CampusCode[] = ['FLO'];
  let departments: string[] = [];
  let delayMs = 400;
  let maxPages: number | undefined;
  let outDir = 'public/data';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--semester' && next) {
      semesters = next.split(',').map((s) => s.trim()).filter(Boolean);
      i++;
    } else if (arg === '--campus' && next) {
      campuses = next
        .split(',')
        .map((c) => c.trim().toUpperCase() as CampusCode)
        .filter(Boolean);
      i++;
    } else if (arg === '--departments' && next) {
      departments = next
        .split(',')
        .map((d) => d.trim().toUpperCase())
        .filter(Boolean);
      i++;
    } else if (arg === '--delay-ms' && next) {
      delayMs = Math.max(250, Number.parseInt(next, 10) || 400);
      i++;
    } else if (arg === '--max-pages' && next) {
      maxPages = Math.max(1, Number.parseInt(next, 10) || 1);
      i++;
    } else if (arg === '--out-dir' && next) {
      outDir = next;
      i++;
    }
  }

  return { semesters, campuses, departments, delayMs, maxPages, outDir };
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(tmpPath, JSON.stringify(data), 'utf8');
  await rename(tmpPath, filePath);
}

async function readExistingManifest(manifestPath: string): Promise<CatalogManifest> {
  try {
    const raw = await readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(raw) as CatalogManifest;
    if (Array.isArray(parsed.datasets)) return parsed;
  } catch {
    // Missing or invalid manifest starts fresh
  }
  return { updatedAt: new Date().toISOString(), datasets: [] };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function loadOtherCampusesKeys(outRoot: string, semester: string): Promise<Set<string>> {
  const keys = new Set<string>();
  const physical: CampusCode[] = ['FLO', 'JOI', 'CBS', 'ARA', 'BLN'];
  for (const campus of physical) {
    try {
      const raw = await readFile(join(outRoot, `${semester}-${campus}.json`), 'utf8');
      const parsed = JSON.parse(raw) as CatalogData;
      for (const c of parsed.courses) {
        for (const cls of c.classes) {
          keys.add(`${c.code}::${cls.id}`);
        }
      }
    } catch {
      // Optional campus file not yet collected
    }
  }
  return keys;
}

async function collectCatalog(
  client: PoliteCagrClient,
  semester: string,
  campus: CampusCode,
  departments: string[],
  delayMs: number,
  outRoot: string,
  maxPages?: number
): Promise<CatalogData> {
  const campusInfo = CAMPUSES.find((c) => c.code === campus);
  if (!campusInfo) {
    throw new Error(`Campus desconhecido: ${campus}`);
  }

  let allRows: RawCagrRow[] = [];

  if (departments.length > 0) {
    for (const dept of departments) {
      process.stdout.write(`  [${semester}/${campus}] Coletando depto ${dept}... `);
      const res = await client.collectAllPages({
        semester,
        campusCagrId: campusInfo.cagrId,
        department: dept,
        delayMs,
        maxPages,
      });
      allRows.push(...res.rows);
      console.log(`${res.rows.length} turmas`);
      await sleep(delayMs);
    }
  } else {
    const res = await client.collectAllPages({
      semester,
      campusCagrId: campusInfo.cagrId,
      delayMs,
      maxPages,
      onPage: ({ page, totalPages, rowsSoFar, totalExpected }) => {
        process.stdout.write(
          `\r  [${semester}/${campus}] Página ${page}/${totalPages} (${rowsSoFar}/${totalExpected} turmas)`
        );
      },
    });
    allRows.push(...res.rows);
    process.stdout.write('\n');
  }

  if (campus === 'EAD' && departments.length === 0) {
    const physicalKeys = await loadOtherCampusesKeys(outRoot, semester);
    if (physicalKeys.size > 0) {
      const before = allRows.length;
      allRows = allRows.filter((r) => !physicalKeys.has(`${r.courseCode}::${r.classId}`));
      console.log(
        `  [${semester}/EAD] Removidas ${before - allRows.length} turmas presenciais (restam ${allRows.length} EaD).`
      );
    }
  }

  return groupRowsToCatalog(allRows, {
    semester,
    campus,
    source: 'cagr-live',
    ...(departments.length > 0 ? { partialDepartments: departments } : {}),
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const outRoot = resolve(args.outDir);
  await mkdir(outRoot, { recursive: true });

  const manifestPath = join(outRoot, 'manifest.json');
  const manifest = await readExistingManifest(manifestPath);

  const client = new PoliteCagrClient();
  console.log('Inicializando sessão educada no CAGR/UFSC...');
  const meta = await client.initSession();
  console.log(
    `Sessão pronta. Semestres disponíveis no CAGR: ${meta.semesters.slice(0, 6).join(', ')}...`
  );

  for (const semester of args.semesters) {
    for (const campus of args.campuses) {
      console.log(`\nColetando ${semester} · ${campus}...`);
      const catalog = await collectCatalog(
        client,
        semester,
        campus,
        args.departments,
        args.delayMs,
        outRoot,
        args.maxPages
      );

      const report = validateCatalog(catalog);
      if (!report.valid) {
        console.error(`Falha de validação em ${semester}/${campus}:`, report.errors);
        process.exitCode = 1;
        continue;
      }

      const fileName = `${semester}-${campus}.json`;
      const targetPath = join(outRoot, fileName);
      await atomicWriteJson(targetPath, catalog);

      const entry: CatalogManifestEntry = {
        semester,
        campus,
        file: `/data/${fileName}`,
        generatedAt: catalog.generatedAt,
        source: catalog.source,
        courseCount: report.stats.courses,
        classCount: report.stats.classes,
        ...(catalog.partialDepartments ? { partialDepartments: catalog.partialDepartments } : {}),
      };

      const existingIdx = manifest.datasets.findIndex(
        (d) => d.semester === semester && d.campus === campus
      );
      if (existingIdx >= 0) {
        manifest.datasets[existingIdx] = entry;
      } else {
        manifest.datasets.push(entry);
      }

      console.log(
        `  Validado e gravado: ${fileName} (${report.stats.courses} disciplinas, ${report.stats.classes} turmas, ${report.stats.cancelled} canceladas)`
      );
    }
  }

  manifest.updatedAt = new Date().toISOString();
  manifest.datasets.sort((a, b) => {
    if (b.semester !== a.semester) return b.semester.localeCompare(a.semester);
    return a.campus.localeCompare(b.campus);
  });

  await atomicWriteJson(manifestPath, manifest);
  console.log(`\nManifest atualizado em ${manifestPath}`);
}

main().catch((err) => {
  console.error('Erro fatal na coleta CAGR:', err);
  process.exit(1);
});
