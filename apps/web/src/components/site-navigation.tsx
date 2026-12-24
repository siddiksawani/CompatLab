"use client";
import { usePathname } from "next/navigation";

export function SiteNavigation() {
  const path = usePathname();
  return (
    <nav aria-label="Main navigation">
      <a href="/" aria-current={path === "/" ? "page" : undefined}>
        Search
      </a>
      <a
        href="/npm/compatibility"
        aria-current={path.startsWith("/npm/") || path.startsWith("/reports/") ? "page" : undefined}
      >
        Reports
      </a>
      <a href="/scan" aria-current={path === "/scan" ? "page" : undefined}>
        Project checker
      </a>
      <a href="/methodology" aria-current={path === "/methodology" ? "page" : undefined}>
        Methodology
      </a>
      <a href="https://github.com/siddiksawani/CompatLab" rel="noreferrer">
        GitHub
      </a>
    </nav>
  );
}
