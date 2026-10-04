import { useNavigate, useLocation } from 'react-router-dom';
import { Search, Bell, Menu, Settings, LogOut, ChevronDown } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { useEffect, useRef, useState } from 'react';

// Maps route paths to human-readable page titles
const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'DASHBOARD',
  '/borrow': 'BORROW EQUIPMENT',
  '/returns': 'RETURNS',
  '/inventory': 'INVENTORY',
  '/reports': 'REPORTS',
  '/audit': 'AUDIT LOGS',
  '/sync': 'SYNC CENTER',
  '/users': 'USERS',
  // '/settings': 'SETTINGS',
};

export function Navbar() {
  const { user, logout } = useAuthStore();
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const location = useLocation();
  const nav = useNavigate();
  const [searchFocused, setSearchFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close account menu on outside click / Escape / route change
  useEffect(() => { 
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Resolve page title from current path
  const basePath = '/' + (location.pathname.split('/')[1] ?? 'dashboard');
  const pageTitle = PAGE_TITLES[basePath] ?? 'LabTrack';

  // User initials for avatar
  const initials = user?.fullName
    ?.split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() ?? '?';

  return (
    <header className="flex items-center gap-4 border-b border-slate-200/80 bg-white px-5 py-3">
      {/* Mobile hamburger */}
      <button
        onClick={toggleSidebar}
        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 lg:hidden"
        aria-label="Toggle sidebar"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Page title + Greeting */}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-bold text-slate-800">{pageTitle}</h2>
      </div>

      {/* Search bar */}
      <div className={`hidden sm:flex items-center gap-2 rounded-xl border bg-slate-50 px-3 py-2 transition-all duration-200 ${
        searchFocused
          ? 'border-teal-300 bg-white ring-2 ring-teal-100 w-72'
          : 'border-slate-200 w-56 hover:border-slate-300'
      }`}>
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          type="text"
          placeholder="Search anything..."
          className="w-full bg-transparent text-sm text-slate-700 placeholder:text-slate-400 outline-none"
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
        />
      </div>

      {/* Notification bell */}
      <button
        className="relative flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
        aria-label="Notifications"
      >
        <Bell className="h-[18px] w-[18px]" />
      </button>

      {/* Divider */}
      <div className="hidden md:block h-8 w-px bg-slate-200" />

      {/* User account menu */}
      <div ref={menuRef} className="relative">
        <button
          onClick={() => setMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="Account menu"
          className={`flex items-center gap-2.5 rounded-xl p-1 pr-1 transition-colors hover:bg-slate-100 md:pl-1 md:pr-2 ${
            menuOpen ? 'bg-slate-100' : ''
          }`}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-400 to-teal-600 text-xs font-bold text-white shadow-sm">
            {initials}
          </div>
          <div className="hidden min-w-0 text-left md:block">
            <p className="truncate text-sm font-semibold leading-tight text-slate-700">{user?.fullName}</p>
            <p className="truncate text-[11px] leading-tight text-slate-400">{user?.role}</p>
          </div>
          <ChevronDown className={`hidden h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 md:block ${menuOpen ? 'rotate-180' : ''}`} />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg shadow-slate-900/5"
          >
            {/* Mobile-only identity (name already visible on md+) */}
            <div className="border-b border-slate-100 px-4 py-2.5 md:hidden">
              <p className="truncate text-sm font-semibold text-slate-700">{user?.fullName}</p>
              <p className="truncate text-[11px] text-slate-400">{user?.role}</p>
            </div>
            {user?.role === 'ADMIN' && (
              <button
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  nav('/settings');
                }}
                className="flex w-full items-center gap-2.5 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <Settings className="h-4 w-4 text-slate-400" />
                Settings
              </button>
            )}
            <button
              role="menuitem"
              onClick={async () => {
                setMenuOpen(false);
                await logout();
                nav('/login');
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600"
            >
              <LogOut className="h-4 w-4 text-slate-400" />
              Log out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
