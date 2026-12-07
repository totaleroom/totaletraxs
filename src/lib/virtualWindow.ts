export interface VirtualRange {
  startIndex: number;
  endIndex: number;
  totalHeight: number;
  paddingTop: number;
  paddingBottom: number;
}

/**
 * Computes an overscanned fixed-height vertical slice and top/bottom spacer offsets.
 */
export function computeFixedVirtualRange(
  totalCount: number,
  rowHeight: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = 8
): VirtualRange {
  if (totalCount <= 0 || rowHeight <= 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      totalHeight: 0,
      paddingTop: 0,
      paddingBottom: 0,
    };
  }

  const totalHeight = totalCount * rowHeight;
  if (viewportHeight <= 0) {
    const endIndex = Math.min(totalCount, Math.max(30, overscan * 4));
    return {
      startIndex: 0,
      endIndex,
      totalHeight,
      paddingTop: 0,
      paddingBottom: Math.max(0, (totalCount - endIndex) * rowHeight),
    };
  }

  const safeScrollTop = Math.max(0, scrollTop);
  const visibleStart = Math.floor(safeScrollTop / rowHeight);
  const visibleEnd = Math.ceil((safeScrollTop + viewportHeight) / rowHeight);
  const startIndex = Math.max(0, visibleStart - overscan);
  const endIndex = Math.min(totalCount, visibleEnd + overscan);

  return {
    startIndex,
    endIndex,
    totalHeight,
    paddingTop: startIndex * rowHeight,
    paddingBottom: Math.max(0, (totalCount - endIndex) * rowHeight),
  };
}

/**
 * Returns sorted unique row indices in [0, totalCount) for [startIndex, endIndex) plus pinned indices.
 */
export function getVisibleIndicesWithPinned(
  startIndex: number,
  endIndex: number,
  totalCount: number,
  pinnedIndices: number[]
): number[] {
  if (totalCount <= 0) return [];
  const clampedStart = Math.max(0, Math.min(totalCount, startIndex));
  const clampedEnd = Math.max(clampedStart, Math.min(totalCount, endIndex));

  const before: number[] = [];
  const after: number[] = [];
  for (const idx of pinnedIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= totalCount) continue;
    if (idx < clampedStart) before.push(idx);
    else if (idx >= clampedEnd) after.push(idx);
  }

  before.sort((a, b) => a - b);
  after.sort((a, b) => a - b);

  const result: number[] = [];
  for (const idx of before) {
    if (result[result.length - 1] !== idx) result.push(idx);
  }
  for (let i = clampedStart; i < clampedEnd; i++) {
    result.push(i);
  }
  for (const idx of after) {
    if (result[result.length - 1] !== idx) result.push(idx);
  }
  return result;
}
