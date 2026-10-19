import { Outlet } from 'react-router-dom';
import { Sidebar } from '../components/layout/Sidebar';
import { Navbar } from '../components/layout/Navbar';
import { ConnectivityBanner } from '../components/feedback/ConnectivityBanner';
import { Toaster } from '../components/feedback/Toaster';

export function DashboardLayout() {
  return (
    <div className="flex h-screen overflow-hidden bg-white">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        <Navbar />
        <ConnectivityBanner />
        <main className="mx-auto w-full min-w-0 max-w-[1400px] flex-1 space-y-6 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
      <Toaster />
    </div>
  );
}
