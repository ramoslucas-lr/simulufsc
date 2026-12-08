import { describe, expect, it } from 'vitest';
import {
  countDailyGaps,
  countDaysUsed,
  countMaskBits,
  emptyMask,
  hasConflict,
  isSlotSet,
  meetingsToMask,
  mergeMasks,
  parseScheduleToken,
  setSlotInMask,
  toggleSlotInMask,
} from '../src/lib/schedule';

describe('Schedule 84-bit Bitmask Engine', () => {
  it('encodes all 6 days and 14 time slots without collisions', () => {
    const seen = new Set<string>();
    for (let day = 2; day <= 7; day++) {
      for (let slot = 0; slot < 14; slot++) {
        const m = setSlotInMask(emptyMask(), day, slot, true);
        expect(isSlotSet(m, day, slot)).toBe(true);
        expect(countMaskBits(m)).toBe(1);
        const key = m.join(':');
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    expect(seen.size).toBe(84);
  });

  it('detects cross-shift overlap accurately (4.1620-3 vs 4.1830-2)', () => {
    const mA = parseScheduleToken('4.1620-3 / CTC-101');
    const mB = parseScheduleToken('4.1830-2 / CTC-102');
    const mC = parseScheduleToken('4.1920-2 / CTC-103');
    expect(mA && mB && mC).toBeTruthy();

    const maskA = meetingsToMask([mA!]); // slots 8 (16:20), 9 (17:10), 10 (18:30)
    const maskB = meetingsToMask([mB!]); // slots 10 (18:30), 11 (19:20)
    const maskC = meetingsToMask([mC!]); // slots 11 (19:20), 12 (20:20)

    expect(hasConflict(maskA, maskB)).toBe(true);
    expect(hasConflict(maskA, maskC)).toBe(false);
    expect(hasConflict(maskB, maskC)).toBe(true);
  });

  it('toggles slots, counts days used, and counts daily gaps accurately', () => {
    let m = emptyMask();
    m = toggleSlotInMask(m, 2, 0); // Mon 07:30
    m = toggleSlotInMask(m, 2, 1); // Mon 08:20
    m = toggleSlotInMask(m, 2, 3); // Mon 10:10 -> 1 gap at slot 2 (09:10)
    m = toggleSlotInMask(m, 4, 5); // Wed 13:30
    m = toggleSlotInMask(m, 4, 8); // Wed 16:20 -> 2 gaps (slots 6, 7)

    expect(countDaysUsed(m)).toBe(2);
    expect(countMaskBits(m)).toBe(5);
    expect(countDailyGaps(m)).toBe(3);

    const toggledOff = toggleSlotInMask(m, 2, 3);
    expect(isSlotSet(toggledOff, 2, 3)).toBe(false);
    expect(countDailyGaps(mergeMasks(emptyMask(), toggledOff))).toBe(2);
  });
});
