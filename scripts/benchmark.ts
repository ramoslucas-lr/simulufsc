import { emptyMask, setSlotInMask } from '../src/lib/schedule';
import { SearchIndex } from '../src/lib/search';
import { solveSchedules } from '../src/lib/solver';
import { generateScaleCatalog } from '../tests/fixtures/generate-scale-dataset';

function stats(samples: number[]): { p50: string; p95: string; max: string } {
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const max = sorted[sorted.length - 1];
  return {
    p50: `${p50.toFixed(3)} ms`,
    p95: `${p95.toFixed(3)} ms`,
    max: `${max.toFixed(3)} ms`,
  };
}

function bench(iterations: number, fn: () => void) {
  // Warmup
  for (let i = 0; i < 10; i++) fn();
  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  return stats(times);
}

const catalog = generateScaleCatalog(1500, 5500);
const totalClasses = catalog.courses.reduce((acc, c) => acc + c.classes.length, 0);
console.log(
  `Scale Dataset: ${catalog.courses.length} disciplinas, ${totalClasses} turmas`
);

const tIndex0 = performance.now();
const index = new SearchIndex(catalog);
const tIndexMs = performance.now() - tIndex0;
console.log(`Index Build Time: ${tIndexMs.toFixed(2)} ms`);

const searchQueries = ['INE', 'calculo experimental', 'Juliana', 'INE510'];
for (const q of searchQueries) {
  const s = bench(100, () => {
    index.search(q, { hideCancelled: true }, 50);
  });
  console.log(`Search("${q}") -> p50: ${s.p50}, p95: ${s.p95}, max: ${s.max}`);
}

// Pick 5 typical courses with ~3-5 classes each
const courses5 = catalog.courses.slice(0, 5).map((course) => ({ course }));
const b5 = bench(100, () => {
  solveSchedules({ courses: courses5, blockedMask: emptyMask(), sortBy: 'balanced' });
});
const r5 = solveSchedules({ courses: courses5, blockedMask: emptyMask(), sortBy: 'balanced' });
console.log(
  `Solver (5 courses, ${r5.totalFound} combos) -> p50: ${b5.p50}, p95: ${b5.p95}, max: ${b5.max}`
);

// Pick 7 heavy courses with high branching
const heavyCourses = catalog.courses
  .filter((c) => c.classes.length >= 4)
  .slice(0, 7)
  .map((course) => ({ course }));
const b7 = bench(50, () => {
  solveSchedules({ courses: heavyCourses, blockedMask: emptyMask(), sortBy: 'fewest_gaps' });
});
const r7 = solveSchedules({ courses: heavyCourses, blockedMask: emptyMask(), sortBy: 'fewest_gaps' });
console.log(
  `Solver (7 heavy courses, ${r7.totalFound}${r7.truncated ? '+' : ''} combos) -> p50: ${b7.p50}, p95: ${b7.p95}, max: ${b7.max}`
);

// Blocked entire morning shift
let morningBlocked = emptyMask();
for (let d = 2; d <= 6; d++) {
  for (let s = 0; s < 5; s++) {
    morningBlocked = setSlotInMask(morningBlocked, d, s, true);
  }
}
const bBlocked = bench(100, () => {
  solveSchedules({ courses: heavyCourses, blockedMask: morningBlocked, sortBy: 'balanced' });
});
console.log(`Solver (7 courses + morning blocked) -> p50: ${bBlocked.p50}, p95: ${bBlocked.p95}, max: ${bBlocked.max}`);
