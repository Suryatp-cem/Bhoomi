import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";

const COOKIE_NAME = "bhoomi_session";
const ACTIVITY_COOKIE_NAME = "bhoomi_last_active";
const SESSION_VERSION = 2;
const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes of inactivity

const PROTECTED_ROUTES = [
  "/dashboard",
  "/alerts",
  "/today-schedule",
  "/farm-registration",
  "/sensor-registration",
  "/farms",
  "/crop-information",
  "/field-monitoring",
  "/sensor-management",
  "/sensor-data-input",
  "/sensor-history",
  "/weather",
  "/irrigation-prediction",
  "/irrigation-schedule",
  "/water-requirement",
  "/irrigation-recommendations",
  "/dataset-management",
  "/ml-model",
  "/prediction-history",
  "/profile",
  "/language-settings",
];
const AUTH_ROUTES = ["/login", "/register"];

const ONBOARDING_ROUTES = ["/farm-registration", "/sensor-registration"];

async function inspectSessionToken(
  token: string | undefined
): Promise<{ valid: boolean; onboarding: boolean }> {
  if (!token) return { valid: false, onboarding: false };
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) return { valid: false, onboarding: false };
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    const typed = payload as { farmer?: unknown; onboarding?: unknown; v?: unknown };
    const hasFarmer = Boolean(typed && typeof typed === "object" && typed.farmer && typed.v === SESSION_VERSION);
    const onboarding = Boolean(typed && typeof typed === "object" && typed.onboarding === true);
    return { valid: hasFarmer, onboarding };
  } catch {
    return { valid: false, onboarding: false };
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const rawToken = req.cookies.get(COOKIE_NAME)?.value;
  const rawLastActive = req.cookies.get(ACTIVITY_COOKIE_NAME)?.value;
  const session = await inspectSessionToken(rawToken);

  const isProtected = PROTECTED_ROUTES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const isOnboardingRoute = ONBOARDING_ROUTES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const isAuthRoute = AUTH_ROUTES.includes(pathname);

  const lastActiveMs = rawLastActive ? Number(rawLastActive) : NaN;
  const isIdleExpired =
    Number.isFinite(lastActiveMs) && Date.now() - lastActiveMs > IDLE_TIMEOUT_MS;

  if (isProtected && (!session.valid || isIdleExpired)) {
    const target = isIdleExpired && session.valid ? "/login?reason=idle" : "/login";
    const res = NextResponse.redirect(new URL(target, req.url));
    if (rawToken) res.cookies.delete(COOKIE_NAME);
    if (rawLastActive) res.cookies.delete(ACTIVITY_COOKIE_NAME);
    return res;
  }

  if (isProtected && session.valid && session.onboarding && !isOnboardingRoute) {
    return NextResponse.redirect(new URL("/farm-registration?onboarding=1", req.url));
  }

  if (isAuthRoute) {
    // Always show /login and /register explicitly rather than auto-redirecting into a prior account's dashboard.
    const res = NextResponse.next();
    if (rawToken) res.cookies.delete(COOKIE_NAME);
    if (rawLastActive) res.cookies.delete(ACTIVITY_COOKIE_NAME);
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
    return res;
  }

  const res = NextResponse.next();
  if (isProtected) {
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.cookies.set(ACTIVITY_COOKIE_NAME, String(Date.now()), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });
  }
  return res;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/alerts/:path*",
    "/today-schedule/:path*",
    "/farm-registration/:path*",
    "/sensor-registration/:path*",
    "/farms/:path*",
    "/crop-information/:path*",
    "/field-monitoring/:path*",
    "/sensor-management/:path*",
    "/sensor-data-input/:path*",
    "/sensor-history/:path*",
    "/weather/:path*",
    "/irrigation-prediction/:path*",
    "/irrigation-schedule/:path*",
    "/water-requirement/:path*",
    "/irrigation-recommendations/:path*",
    "/dataset-management/:path*",
    "/ml-model/:path*",
    "/prediction-history/:path*",
    "/profile/:path*",
    "/language-settings/:path*",
    "/login",
    "/register",
  ],
};
