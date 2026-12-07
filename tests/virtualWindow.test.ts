import { describe, expect, it } from 'vitest';
import { computeFixedVirtualRange, getVisibleIndicesWithPinned } from '../src/lib/virtualWindow';

describe('computeFixedVirtualRange', () => {
  it('returns zeroed bounds for empty lists or invalid row heights', () => {
    expect(computeFixedVirtualRange(0, 44, 0, 400)).toEqual({
      startIndex: 0,
      endIndex: 0,
      totalHeight: 0,
      paddingTop: 0,
      paddingBottom: 0,
    });
    expect(computeFixedVirtualRange(10, 0, 0, 400)).toEqual({
      startIndex: 0,
      endIndex: 0,
      totalHeight: 0,
      paddingTop: 0,
      paddingBottom: 0,
    });
  });

  it('uses a safe fallback window before initial viewport height is measured', () => {
    const range = computeFixedVirtualRange(200, 44, 0, 0, 8);
    expect(range.startIndex).toBe(0);
    expect(range.endIndex).toBe(32);
    expect(range.totalHeight).toBe(8800);
    expect(range.paddingTop).toBe(0);
    expect(range.paddingBottom).toBe((200 - 32) * 44);
  });

  it('preserves exact total height invariants across mid-scroll and clamped bounds', () => {
    const mid = computeFixedVirtualRange(500, 44, 4400, 440, 5);
    expect(mid.startIndex).toBe(95);
    expect(mid.endIndex).toBe(115);
    expect(mid.paddingTop + (mid.endIndex - mid.startIndex) * 44 + mid.paddingBottom).toBe(
      mid.totalHeight
    );

    const top = computeFixedVirtualRange(100, 40, -120, 200, 8);
    expect(top.startIndex).toBe(0);
    expect(top.paddingTop).toBe(0);
    expect(top.paddingBottom).toBe((100 - top.endIndex) * 40);

    const bottom = computeFixedVirtualRange(100, 40, 99999, 200, 8);
    expect(bottom.endIndex).toBe(100);
    expect(bottom.paddingBottom).toBe(0);
    expect(
      bottom.paddingTop + (bottom.endIndex - bottom.startIndex) * 40 + bottom.paddingBottom
    ).toBe(bottom.totalHeight);
  });
});

describe('getVisibleIndicesWithPinned', () => {
  it('merges out-of-range pinned indices in sorted deduplicated order', () => {
    expect(getVisibleIndicesWithPinned(10, 14, 100, [42, 3, 12, 3, -1, 100])).toEqual([
      3, 10, 11, 12, 13, 42,
    ]);
    expect(getVisibleIndicesWithPinned(0, 5, 0, [1])).toEqual([]);
  });
});
