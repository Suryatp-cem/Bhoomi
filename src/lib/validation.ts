export function required(v: string) {
  return v.trim().length > 0;
}
export function isMobile(v: string) {
  return /^[6-9]\d{9}$/.test(v.trim());
}
export function isPositive(v: string) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0;
}
