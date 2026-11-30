export interface CursorUsageSnapshot {
  dailyAverage?: number;
  todayTokens?: number;
  totalTokens: number;
}

const asFiniteNumber = (value: unknown): number | undefined => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
};

export const parseCursorUsageSnapshot = (
  raw: string | null
): CursorUsageSnapshot | null => {
  if (!raw?.trim()) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const totalTokens = asFiniteNumber(record.totalTokens);
  if (totalTokens === undefined) {
    return null;
  }

  return {
    dailyAverage: asFiniteNumber(record.dailyAverage),
    todayTokens: asFiniteNumber(record.todayTokens),
    totalTokens,
  };
};
