"use client";

import Link from "next/link";

export default function Navbar({
  user,
  isLoaded,
  isSigningOut,
  onSignOut,
}) {
  return (
    <header className="site-topbar no-print">
      <div className="topbar-inner">
        <Link href="/" className="brand-link">
          <img src="/logo.svg" alt="DataCert" className="brand-logo" />
        </Link>

        <div className="nav-right-group">
          {user ? (
            <>
              <span className="user-badge-pill" title={user.email}>
                {user.name}
              </span>
              <button
                type="button"
                className="btn-nav-outline"
                onClick={onSignOut}
                disabled={isSigningOut}
              >
                {isSigningOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : isLoaded ? (
            <>
              <Link href="/login" className="btn-nav-outline">
                Sign in
              </Link>
              <Link href="/signup" className="btn-nav-primary">
                Get started free
              </Link>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}
