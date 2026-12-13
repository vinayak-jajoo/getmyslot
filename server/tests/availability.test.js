const { overlaps, validateSlot, nextAvailable } = require('../services/availability');

const room = { openMinute: 540, closeMinute: 1080 }; // 09:00-18:00
const b = (start, end) => ({ start, end });
const now = new Date(2030, 0, 15, 10, 0); // 2030-01-15 10:00 local time
const TODAY = '2030-01-15';
const TOMORROW = '2030-01-16';
const anyMsg = expect.any(String);

describe('overlaps', () => {
  test.each([
    ['partial overlap', b(540, 600), b(570, 630), true],
    ['containment', b(540, 660), b(570, 600), true],
    ['identical', b(540, 600), b(540, 600), true],
    ['back-to-back (one ends when the next starts)', b(540, 600), b(600, 660), false],
    ['disjoint', b(540, 570), b(630, 660), false],
  ])('%s', (_, x, y, expected) => {
    expect(overlaps(x, y)).toBe(expected);
    expect(overlaps(y, x)).toBe(expected);
  });
});

describe('nextAvailable', () => {
  test('empty day returns fromMinute', () => {
    expect(nextAvailable(room, [], 60, 600)).toBe(600);
  });

  test('fromMinute before opening starts at opening', () => {
    expect(nextAvailable(room, [], 60, 0)).toBe(540);
  });

  test('rounds fromMinute up to the 30-minute grid', () => {
    expect(nextAvailable(room, [], 60, 615)).toBe(630);
  });

  test('skips past an existing booking', () => {
    expect(nextAvailable(room, [b(540, 660)], 60, 540)).toBe(660);
  });

  test('fits a gap exactly, back-to-back on both sides', () => {
    expect(nextAvailable(room, [b(540, 600), b(660, 720)], 60, 540)).toBe(600);
  });

  test('skips a gap that is too small', () => {
    expect(nextAvailable(room, [b(540, 600), b(630, 720)], 60, 540)).toBe(720);
  });

  test('may end exactly at closing', () => {
    expect(nextAvailable(room, [], 120, 960)).toBe(960);
  });

  test('null when nothing fits before closing', () => {
    expect(nextAvailable(room, [b(540, 1020)], 120, 540)).toBeNull();
    expect(nextAvailable(room, [], 60, 1050)).toBeNull();
  });
});

describe('validateSlot', () => {
  test('valid slot has no errors', () => {
    expect(validateSlot(room, TOMORROW, 540, 600, now)).toEqual({});
  });

  test('start must be a multiple of 30', () => {
    expect(validateSlot(room, TOMORROW, 545, 600, now)).toEqual({ start: anyMsg });
  });

  test('end must be a multiple of 30', () => {
    expect(validateSlot(room, TOMORROW, 540, 610, now)).toEqual({ end: anyMsg });
  });

  test('start must be before end', () => {
    expect(validateSlot(room, TOMORROW, 600, 600, now)).toEqual({ end: anyMsg });
    expect(validateSlot(room, TOMORROW, 660, 600, now)).toEqual({ end: anyMsg });
  });

  test('at most 120 minutes', () => {
    expect(validateSlot(room, TOMORROW, 540, 690, now)).toEqual({ end: anyMsg });
    expect(validateSlot(room, TOMORROW, 540, 660, now)).toEqual({});
  });

  test('must start at or after opening', () => {
    expect(validateSlot(room, TOMORROW, 510, 570, now)).toEqual({ start: anyMsg });
  });

  test('must end at or before closing', () => {
    expect(validateSlot(room, TOMORROW, 1050, 1110, now)).toEqual({ end: anyMsg });
    expect(validateSlot(room, TOMORROW, 1020, 1080, now)).toEqual({});
  });

  test("uses the resource's own hours", () => {
    const lab = { openMinute: 480, closeMinute: 1200 };
    expect(validateSlot(lab, TOMORROW, 480, 540, now)).toEqual({});
    expect(validateSlot(lab, TOMORROW, 1140, 1200, now)).toEqual({});
  });

  test('date in the past', () => {
    expect(validateSlot(room, '2030-01-14', 600, 660, now)).toEqual({ date: anyMsg });
  });

  test('today, start before now is in the past', () => {
    expect(validateSlot(room, TODAY, 540, 600, now)).toEqual({ start: anyMsg });
  });

  test('today, start at or after now is fine', () => {
    expect(validateSlot(room, TODAY, 600, 660, now)).toEqual({});
  });
});
