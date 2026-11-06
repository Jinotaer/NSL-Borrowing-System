import { useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '../components/layout/Sidebar';
import { Navbar } from '../components/layout/Navbar';
import { Toaster } from '../components/feedback/Toaster';

export function DashboardLayout() {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  // The shell is the fixed viewport boundary and <main> owns page scrolling.
  // Reset it on navigation so a scrolled page never leaves the next page with
  // an inherited offset and a blank scroll area below its content.
  useLayoutEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0 });
    window.scrollTo({ top: 0, left: 0 });
  }, [pathname]);

  return (
    <div className="fixed inset-0 flex overflow-hidden bg-white">
      <Sidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
        <Navbar />
        <main
          ref={mainRef}
          className="min-h-0 w-full min-w-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8">
            <Outlet />
          </div>
        </main>
      </div>
      <Toaster />
    </div>
  );
}
