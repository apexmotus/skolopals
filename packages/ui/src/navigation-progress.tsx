"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * A thin bar across the top of the window from the moment an internal link is clicked until the
 * new page's URL is in place, so a click never feels ignored while the server renders. `loading.tsx`
 * takes over once the route starts streaming; this covers the gap before it, and routes without one.
 *
 * Mount once, in each app's root layout.
 */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  );
}

type Phase = "idle" | "running" | "done";

function Bar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [phase, setPhase] = useState<Phase>("idle");
  const giveUp = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The URL changed: the navigation landed.
  const url = `${pathname}?${searchParams.toString()}`;
  const [lastUrl, setLastUrl] = useState(url);
  if (url !== lastUrl) {
    setLastUrl(url);
    if (phase === "running") setPhase("done");
  }

  useEffect(() => {
    if (phase !== "done") return;
    const hide = setTimeout(() => setPhase("idle"), 300);
    return () => clearTimeout(hide);
  }, [phase]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target && link.target !== "_self") return;
      if (link.hasAttribute("download")) return;
      const to = new URL(link.href, window.location.href);
      if (to.origin !== window.location.origin) return;
      // Same page, or only the #fragment changes: nothing to wait for.
      if (to.pathname === window.location.pathname && to.search === window.location.search) return;

      setPhase("running");
      clearTimeout(giveUp.current);
      // A navigation that never lands (offline, an error page) shouldn't leave the bar running.
      giveUp.current = setTimeout(() => setPhase("done"), 15000);
    }
    // Capture phase: next/link calls preventDefault() in its own handler, which runs first otherwise.
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimeout(giveUp.current);
    };
  }, []);

  if (phase === "idle") return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading page"
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]"
    >
      <div className={phase === "running" ? "skolo-progress skolo-progress-running" : "skolo-progress skolo-progress-done"} />
    </div>
  );
}
