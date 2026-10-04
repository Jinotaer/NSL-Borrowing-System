import { Outlet } from 'react-router-dom';
import { Toaster } from '../components/feedback/Toaster';

export function AuthLayout() {
  return (
    <div className="relative min-h-screen w-full overflow-x-hidden font-sans bg-white selection:bg-emerald-500/20 selection:text-emerald-900">
      <Outlet />
      <Toaster />
    </div>
  );
}


