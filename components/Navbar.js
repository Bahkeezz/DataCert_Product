"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/form-checker", label: "Form Checker" },
  { href: "/", label: "Upload Data" },
  { href: "/dqa-score", label: "DQA Score" },
  { href: "/clearance", label: "Clearance" },
  { href: "/history", label: "History" },
];

export default function Navbar() {
  const pathname = usePathname() || "/";
  const [user, setUser] = useState(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const isAuthRoute =
    pathname.startsWith("/login") || pathname.startsWith("/signup");
  const isApprovalRoute = pathname.startsWith("/approval");

  useEffect(() => {
    let cancelled = false;

    async function loadSession() {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (!cancelled) {
          if (res.ok) {
            const data = await res.json();
            setUser(data.user || null);
          } else {
            setUser(null);
            if (res.status === 401 && !isAuthRoute && !isApprovalRoute) {
              window.location.assign("/login");
              return;
            }
          }
        }
      } catch {
        if (!cancelled) {
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoaded(true);
        }
      }
    }

    loadSession();
    return () => {
      cancelled = true;
    };
  }, [pathname, isAuthRoute, isApprovalRoute]);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  }

  const showWorkspaceNav = !isAuthRoute && (!isApprovalRoute || Boolean(user));

  return (
    <header className="site-topbar no-print">
      <div className="topbar-inner">
        <Link href={user ? "/" : "/login"} className="brand-link">
          <img src="/logo.svg" alt="DataCert" className="brand-logo" />
        </Link>

        {showWorkspaceNav && (
          <nav aria-label="Primary navigation">
            <ul className="topbar-nav">
              {NAV_ITEMS.map((item) => {
                const isActive =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`topbar-link ${
                        isActive ? "topbar-link-active" : ""
                      }`}
                      aria-current={isActive ? "page" : undefined}
                    >
                      {isActive && (
                        <span className="active-olive-dot" aria-hidden="true" />
                      )}
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

        <div className="nav-right-group">
          {user ? (
            <>
              <span className="user-badge-pill" title={user.email}>
                {user.name}
              </span>
              <button
                type="button"
                className="btn-nav-outline"
                onClick={handleSignOut}
                disabled={isSigningOut}
              >
                {isSigningOut ? "Signing out..." : "Sign Out"}
              </button>
            </>
          ) : isLoaded ? (
            <>
              {!pathname.startsWith("/login") && (
                <Link href="/login" className="btn-nav-outline">
                  Sign In
                </Link>
              )}
              {!pathname.startsWith("/signup") && (
                <Link href="/signup" className="btn-nav-primary">
                  Sign Up
                </Link>
              )}
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}
