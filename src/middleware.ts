import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PROTECTED_ROUTES = [
  "/dashboard",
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

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const token = req.cookies.get("bhoomi_session")?.value;

  const isProtected = PROTECTED_ROUTES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const isAuthRoute = AUTH_ROUTES.includes(pathname);

  if (isProtected && !token) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  if (isAuthRoute && token) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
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
