"use client";

import { usePathname } from "next/navigation";

export default function PageContainer({ children }) {
  const pathname = usePathname() || "/";
  const isAuthPage =
    pathname.startsWith("/login") || pathname.startsWith("/signup");

  if (isAuthPage) {
    return <>{children}</>;
  }

  return <div className="page-container">{children}</div>;
}
