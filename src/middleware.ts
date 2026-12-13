import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";

const COOKIE_NAME = "bhoomi_session";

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
    const hasFarmer = Boolean(payload && typeof payload === "object" && "farmer" in payload);
    const onboarding = Boolean(
      payload && typeof payload === "object" && (payload as { onboarding?: unknown }).onboarding === true
    );
    return { valid: hasFarmer, onboarding };
  } catch {
    return { valid: false, onboarding: false };
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const rawToken = req.cookies.get(COOKIE_NAME)?.value;
  const session = await inspectSessionToken(rawToken);

  const isProtected = PROTECTED_ROUTES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const isOnboardingRoute = ONBOARDING_ROUTES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const isAuthRoute = AUTH_ROUTES.includes(pathname);

  if (isProtected && !session.valid) {
    const res = NextResponse.redirect(new URL("/login", req.url));
    if (rawToken) res.cookies.delete(COOKIE_NAME);
    return res;
  }

  if (isProtected && session.valid && session.onboarding && !isOnboardingRoute) {
    return NextResponse.redirect(new URL("/farm-registration?onboarding=1", req.url));
  }

  if (isAuthRoute) {
    if (session.valid && !session.onboarding) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
    const res = NextResponse.next();
    if (rawToken) res.cookies.delete(COOKIE_NAME);
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
    return res;
  }

  const res = NextResponse.next();
  if (isProtected) {
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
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
