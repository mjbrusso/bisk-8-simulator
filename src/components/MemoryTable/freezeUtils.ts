export interface FreezeCapacity {
  n: number;
  maxFrozen: number;
  firstEnabledIndex: number;
}

export function computeFreezeCapacity({
  totalRows,
  bodyHeight,
  headerHeight,
  rowHeight,
}: {
  totalRows: number;
  bodyHeight: number;
  headerHeight: number;
  rowHeight: number;
}): FreezeCapacity {
  const n = rowHeight > 0 ? Math.floor((bodyHeight - headerHeight) / rowHeight) : 0;
  const maxFrozen = Math.max(n - 2, 0);
  return {
    n,
    maxFrozen,
    firstEnabledIndex: Math.max(totalRows - maxFrozen, 0),
  };
}
