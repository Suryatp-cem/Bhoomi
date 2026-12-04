export function required(v: string) {
  return v.trim().length > 0;
}

/**
 * Normalizes a mobile number into E.164 format (e.g. "+918921068576").
 * Accepts full E.164 ("+918921068576", "+14155552671"), 10-digit Indian ("8921068576"),
 * or "91" + 10-digit Indian ("918921068576"). Returns null if invalid.
 */
export function normalizeMobileE164(v: string | null | undefined): string | null {
  const cleaned = String(v ?? "")
    .trim()
    .replace(/[\s\-().]/g, "");
  if (!cleaned) return null;
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
  if (/^[6-9]\d{9}$/.test(cleaned)) return `+91${cleaned}`;
  if (/^91[6-9]\d{9}$/.test(cleaned)) return `+${cleaned}`;
  return null;
}

/**
 * Returns candidate formats for DB lookup so both legacy 10-digit rows
 * and E.164 "+91..." rows match seamlessly during login and duplicate checks.
 */
export function mobileLookupCandidates(v: string | null | undefined): string[] {
  const raw = String(v ?? "").trim();
  const e164 = normalizeMobileE164(raw);
  const out = new Set<string>();
  if (raw) out.add(raw);
  if (e164) {
    out.add(e164);
    if (e164.startsWith("+91") && e164.length === 13) {
      out.add(e164.slice(3));
    }
  }
  return Array.from(out);
}

export function isMobile(v: string) {
  return normalizeMobileE164(v) !== null;
}

export function isPositive(v: string) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0;
}
