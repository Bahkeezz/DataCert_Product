import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "./lib/session-token";

const PROTECTED_PATHS = [
  "/account",
  "/check-data",
  "/dqa-score",
  "/form-checker",
  "/clearance",
  "/history",
];

const AUTH_PAGES = ["/login", "/signup"];

function matchesRoute(pathname, route) {
  if (route === "/") {
    return pathname === "/";
  }
  return pathname === route || pathname.startsWith(`${route}/`);
}

export async function middleware(request) {
  const { pathname, search } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/approval") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const isProtected = PROTECTED_PATHS.some((route) =>
    matchesRoute(pathname, route)
  );
  const isAuthPage = AUTH_PAGES.some((route) => matchesRoute(pathname, route));

  if (!isProtected && !isAuthPage) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (isProtected && !session) {
    const loginUrl = new URL("/login", request.url);
    const nextPath = `${pathname}${search || ""}`;
    if (nextPath && nextPath !== "/") {
      loginUrl.searchParams.set("next", nextPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthPage && session) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
