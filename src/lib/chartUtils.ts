export interface NormalizedDomain {
  from: number;
  to: number;
}

export function normalizeTimeDomain(
  from: number,
  to: number,
  xs: number[],
  dateOnly = false,
): NormalizedDomain {
  const validXs = xs.filter((n) => Number.isFinite(n));
  let safeFrom = Number.isFinite(from)
    ? from
    : validXs.length > 0
      ? Math.min(...validXs)
      : Date.now() - 86_400_000;
  let safeTo = Number.isFinite(to)
    ? to
    : validXs.length > 0
      ? Math.max(...validXs)
      : safeFrom + 86_400_000;

  if (validXs.length > 0) {
    const dataMin = Math.min(...validXs);
    const dataMax = Math.max(...validXs);
    if (dataMin < safeFrom) safeFrom = dataMin;
    if (dataMax > safeTo) safeTo = dataMax;
  }

  if (safeTo - safeFrom < 60_000) {
    const center = (safeFrom + safeTo) / 2;
    const halfSpan = dateOnly ? 12 * 3_600_000 : 30 * 60_000;
    safeFrom = center - halfSpan;
    safeTo = center + halfSpan;
  }

  return { from: safeFrom, to: safeTo };
}

function niceStep(roughStep: number): number {
  if (!Number.isFinite(roughStep) || roughStep <= 0) return 1;
  const exp = Math.floor(Math.log10(roughStep));
  const pow = 10 ** exp;
  const frac = roughStep / pow;
  if (frac <= 1) return 1 * pow;
  if (frac <= 2) return 2 * pow;
  if (frac <= 2.5) return 2.5 * pow;
  if (frac <= 5) return 5 * pow;
  return 10 * pow;
}

export function formatTickNumber(v: number): string {
  const rounded = Math.round(v * 100) / 100;
  if (Object.is(rounded, -0)) return "0";
  if (Math.abs(rounded) >= 1000) return Math.round(rounded).toLocaleString();
  if (Number.isInteger(rounded)) return String(rounded);
  return String(Math.round(rounded * 10) / 10);
}

export function computeNumericDomain(
  values: number[],
  yMin?: number,
  yMax?: number,
): { lo: number; hi: number; ticks: number[] } {
  const finite = values.filter((v) => Number.isFinite(v));
  const dataMin = finite.length > 0 ? Math.min(...finite) : 0;
  const dataMax = finite.length > 0 ? Math.max(...finite) : 10;

  let lo = yMin !== undefined ? Math.min(yMin, dataMin) : dataMin;
  let hi = yMax !== undefined ? Math.max(yMax, dataMax) : dataMax;

  if (lo === hi) {
    if (yMin !== undefined && yMax !== undefined && yMax > yMin) {
      lo = yMin;
      hi = yMax;
    } else if (yMin !== undefined && lo <= yMin) {
      hi = lo + (Math.abs(lo) > 10 ? Math.ceil(Math.abs(lo) * 0.2) : 5);
    } else {
      lo = lo - 1;
      hi = hi + 1;
    }
  } else {
    const span = hi - lo;
    if (yMin === undefined) lo = lo - span * 0.1;
    if (yMax === undefined) hi = hi + span * 0.12;
  }

  const rawStep = (hi - lo) / 4;
  const step = niceStep(rawStep);

  const snappedLo = yMin !== undefined ? lo : Math.floor(lo / step) * step;
  const snappedHi = yMax !== undefined ? hi : Math.ceil(hi / step) * step;
  const finalLo = snappedLo;
  const finalHi = snappedHi > finalLo ? snappedHi : finalLo + step;

  const ticks: number[] = [];
  for (let i = 0; i <= 4; i++) {
    ticks.push(finalLo + ((finalHi - finalLo) * i) / 4);
  }

  return { lo: finalLo, hi: finalHi, ticks };
}

export interface XTickItem {
  ms: number;
  x: number;
  label: string;
  anchor: "start" | "middle" | "end";
}

export function formatXAxisLabel(ms: number, spanMs: number, dateOnly: boolean): string {
  const d = new Date(ms);
  if (dateOnly || spanMs > 5 * 86_400_000) {
    return d.toLocaleDateString([], { day: "numeric", month: "short" });
  }
  if (spanMs > 24 * 3_600_000) {
    return d.toLocaleString([], {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function buildNonOverlappingXTicks(
  from: number,
  to: number,
  dateOnly: boolean,
  px: (ms: number) => number,
  minGapPx = 105,
): XTickItem[] {
  const span = Math.max(1, to - from);
  const count = 5;
  const candidates: XTickItem[] = Array.from({ length: count }, (_, i) => {
    const ms = from + (span * i) / (count - 1);
    return {
      ms,
      x: px(ms),
      label: formatXAxisLabel(ms, span, dateOnly),
      anchor: i === 0 ? "start" : i === count - 1 ? "end" : "middle",
    };
  });

  const kept: XTickItem[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (kept.length === 0) {
      kept.push(c);
      continue;
    }
    const prev = kept[kept.length - 1];
    const isLast = i === candidates.length - 1;
    if (c.label === prev.label && !isLast) continue;
    if (Math.abs(c.x - prev.x) < minGapPx) {
      if (isLast && kept.length > 1) {
        kept[kept.length - 1] = c;
      }
      continue;
    }
    if (c.label === prev.label) continue;
    kept.push(c);
  }
  return kept;
}
