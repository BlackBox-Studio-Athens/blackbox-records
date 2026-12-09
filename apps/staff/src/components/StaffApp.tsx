import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import StaffShell from './shell/StaffShell';
import type { OpenScreen } from './staff-router';

/**
 * One persistent Staff app. Each page document renders its own screen first; once the router has loaded, links, Back
 * and Forward change the screen in place through the History API, keeping the shell, loaded code and read cache.
 */
export default function StaffApp({ children, ...shell }: ComponentProps<typeof StaffShell>) {
  const [open, setOpen] = useState<OpenScreen | null>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    // The router stays out of each page's first script graph and its server render (see astro.config.mjs).
    // Until it loads, links load their page as before.
    void import('./staff-router').then(
      ({ startStaffRouter }) => {
        if (!cancelled) stop = startStaffRouter(setOpen, shell.environment);
      },
      () => {},
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [shell.environment]);
  return (
    <StaffShell {...shell} title={open ? open.title : shell.title}>
      {open ? (
        <div className="staff-screen" key={open.visit}>
          <open.Screen push={open.push} />
        </div>
      ) : (
        <PageScreen>{children}</PageScreen>
      )}
    </StaffShell>
  );
}

/** The page document's own screen island. Removing its markup does not stop it, so it is unmounted explicitly. */
function PageScreen({ children }: { children: ReactNode }) {
  useEffect(() => {
    const islands = [...document.querySelectorAll('#main > astro-slot > astro-island')];
    return () => queueMicrotask(() => islands.forEach((island) => island.dispatchEvent(new Event('astro:unmount'))));
  }, []);
  return children;
}
