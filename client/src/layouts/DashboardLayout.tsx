import { useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '../components/layout/Sidebar';
import { Navbar } from '../components/layout/Navbar';
import { ConnectivityBanner } from '../components/feedback/ConnectivityBanner';
import { Toaster } from '../components/feedback/Toaster';

export function DashboardLayout() {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  // The shell is the fixed viewport boundary and <main> owns page scrolling.
  // Reset it on navigation so a scrolled page never leaves the next page with
  // an inherited offset and a blank scroll area below its content.
  useLayoutEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0 });
  }, [pathname]);

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-white">
      <Sidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
        <Navbar />
        <ConnectivityBanner />
        <main
          ref={mainRef}
          className="mx-auto min-h-0 w-full min-w-0 max-w-[1400px] flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6 lg:p-8"
        >
          <Outlet />
        </main>
      </div>
      <Toaster />
    </div>
  );
}
