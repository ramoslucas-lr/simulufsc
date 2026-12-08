import { describe, expect, it } from 'vitest';
import {
  buildGoogleCalendarLinks,
  buildScheduleIcs,
  firstOccurrenceCompactDate,
  getDefaultAcademicTerm,
  toUntilUtc,
} from '../src/lib/calendar-export';
import { meetingsToMask, type ClassRecord } from '../src/lib/schedule';
import type { EquivalenceGroup } from '../src/lib/solver';

function makeGroup(
  courseCode: string,
  classId: string,
  meetings: ClassRecord['meetings'],
  professors: string[] = ['Prof. Teste; Com Vírgula, Silva']
): EquivalenceGroup {
  const cls: ClassRecord = {
    id: classId,
    seatsOffered: 40,
    seatsOccupied: 10,
    specialStudents: 0,
    seatsOpen: 30,
    waitlist: 0,
    cancelled: false,
    professors,
    meetings,
    mask: meetingsToMask(meetings),
  };
  return {
    courseCode,
    mask: cls.mask,
    primaryClass: cls,
    equivalentClasses: [cls],
  };
}

describe('calendar-export', () => {
  it('resolves official UFSC term dates and sensible fallbacks', () => {
    expect(getDefaultAcademicTerm('20271')).toMatchObject({
      startDate: '2027-03-01',
      endDate: '2027-07-09',
    });
    expect(getDefaultAcademicTerm('20262')).toMatchObject({
      startDate: '2026-08-10',
      endDate: '2026-12-12',
    });
    expect(getDefaultAcademicTerm('20282')).toMatchObject({
      startDate: '2028-08-01',
      endDate: '2028-12-10',
    });
  });

  it('computes first weekday occurrence >= startDate and inclusive UNTIL', () => {
    // 2027-03-01 is a Monday (day 2)
    expect(firstOccurrenceCompactDate('2027-03-01', 2)).toBe('20270301');
    expect(firstOccurrenceCompactDate('2027-03-01', 3)).toBe('20270302');
    expect(firstOccurrenceCompactDate('2027-03-01', 7)).toBe('20270306');
    // Starting on a Wednesday (2027-03-03), next Monday is 2027-03-08
    expect(firstOccurrenceCompactDate('2027-03-03', 2)).toBe('20270308');
    expect(toUntilUtc('2027-07-09')).toBe('20270710T025959Z');
  });

  it('builds valid RFC 5545 ICS across UFSC schedule breaks with escaped text', () => {
    const groups = [
      makeGroup('INE5404', '02208A', [
        { day: 3, slotIndex: 2, duration: 3, room: 'CTC-LIICT3', raw: '3.0910-3/CTC-LIICT3' },
      ]),
    ];
    const courseNames = new Map([['INE5404', 'Programação Orientada, Objetos II']]);

    const ics = buildScheduleIcs({
      semester: '20271',
      groups,
      courseNames,
      startDate: '2027-03-01',
      endDate: '2027-07-09',
      now: new Date('2027-02-01T12:00:00Z'),
    });

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART;TZID=America/Sao_Paulo:20270302T091000\r\n');
    expect(ics).toContain('DTEND;TZID=America/Sao_Paulo:20270302T115000\r\n');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270710T025959Z\r\n');
    expect(ics).toContain('SUMMARY:INE5404 — Programação Orientada\\, Objetos II (T02208A)\r\n');
    expect(ics).toContain('Prof. Teste\\; Com Vírgula\\, Silva');
    expect(ics).toContain('LOCATION:CTC-LIICT3\r\n');
  });

  it('groups matching time+room meetings into single BYDAY Google Calendar link and splits distinct rooms', () => {
    const groups = [
      makeGroup('INE5404', '02208A', [
        { day: 3, slotIndex: 2, duration: 3, room: 'CTC-LIICT3', raw: '3.0910-3/CTC-LIICT3' },
        { day: 5, slotIndex: 2, duration: 3, room: 'CTC-LIICT3', raw: '5.0910-3/CTC-LIICT3' },
        { day: 7, slotIndex: 2, duration: 2, room: 'CTC-LAB2', raw: '7.0910-2/CTC-LAB2' },
      ]),
    ];
    const links = buildGoogleCalendarLinks({
      semester: '20271',
      groups,
      courseNames: new Map([['INE5404', 'POO II']]),
      startDate: '2027-03-01',
      endDate: '2027-07-09',
    });

    expect(links).toHaveLength(2);
    const firstUrl = new URL(links[0].url);
    expect(firstUrl.hostname).toBe('calendar.google.com');
    expect(firstUrl.searchParams.get('action')).toBe('TEMPLATE');
    expect(firstUrl.searchParams.get('ctz')).toBe('America/Sao_Paulo');
    expect(firstUrl.searchParams.get('dates')).toBe('20270302T091000/20270302T115000');
    expect(firstUrl.searchParams.get('recur')).toBe(
      'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270710T025959Z'
    );
    expect(links[0].summaryLabel).toBe('Ter/Qui 09:10–11:50');
    expect(links[1].summaryLabel).toBe('Sáb 09:10–11:00');
  });
});
