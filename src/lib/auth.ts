import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const COOKIE_NAME = "bhoomi_session";
const ACTIVITY_COOKIE_NAME = "bhoomi_last_active";
const SESSION_VERSION = 2;

function getSecret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) {
    throw new Error(
      "AUTH_SECRET must be set in .env.local and be at least 32 characters long. Generate one with: openssl rand -base64 32"
    );
  }
  return new TextEncoder().encode(s);
}

// Rate limiting: max 5 failed logins per 10 minutes per mobile+IP key
const FAIL_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS = 5;
type FailRecord = { count: number; firstFail: number };
const failAttempts = new Map<string, FailRecord>();

function failKey(mobile: string, ip: string): string {
  return `${mobile}|${ip}`;
}

export function registerLoginFailure(mobile: string, ip: string): void {
  const key = failKey(mobile, ip);
  const now = Date.now();
  const rec = failAttempts.get(key);
  if (!rec || now - rec.firstFail > FAIL_WINDOW_MS) {
    failAttempts.set(key, { count: 1, firstFail: now });
  } else {
    rec.count += 1;
    failAttempts.set(key, rec);
  }
}

export function isLoginRateLimited(mobile: string, ip: string): { limited: boolean; remainingMs?: number } {
  const key = failKey(mobile, ip);
  const rec = failAttempts.get(key);
  if (!rec) return { limited: false };
  if (rec.count < MAX_FAILS) return { limited: false };
  const remainingMs = rec.firstFail + FAIL_WINDOW_MS - Date.now();
  if (remainingMs <= 0) {
    failAttempts.delete(key);
    return { limited: false };
  }
  return { limited: true, remainingMs };
}

export function clearLoginFailures(mobile: string, ip: string): void {
  failAttempts.delete(failKey(mobile, ip));
}

export interface SessionFarmer {
  farmerId: number;
  name: string;
  mobile: string;
}

export async function createSession(
  farmer: SessionFarmer,
  options?: { onboarding?: boolean }
): Promise<string> {
  const SECRET = getSecret();
  const isOnboarding = Boolean(options?.onboarding);
  const token = await new SignJWT({ farmer, onboarding: isOnboarding, v: SESSION_VERSION })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(isOnboarding ? "2h" : "12h")
    .sign(SECRET);

  const cookieStore = await cookies();
  // Session cookies (no maxAge) so closing the browser/web app automatically logs out.
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
  cookieStore.set(ACTIVITY_COOKIE_NAME, String(Date.now()), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });

  return token;
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  cookieStore.set(ACTIVITY_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
}

export async function getSessionFarmer(): Promise<SessionFarmer | null> {
  const SECRET = getSecret();
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, SECRET);
    const typed = payload as { farmer?: SessionFarmer; v?: number };
    if (typed.v !== SESSION_VERSION) return null;
    const farmer = typed.farmer;
    if (!farmer || !farmer.farmerId) return null;
    return farmer;
  } catch {
    return null;
  }
}
