import { useNavigate, useLocation, NavLink } from 'react-router-dom';
import { Search, Bell, PanelLeft, ChevronRight, Settings, LogOut, X } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { useEffect, useRef, useState } from 'react';

// Maps route paths to human-readable page titles
const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Overview',
  '/borrow': 'Borrow',
  '/returns': 'Returns',
  '/inventory': 'Inventory',
  '/equipment': 'Equipment',
  '/apparatus': 'Apparatus',
  '/reports': 'Reports',
  '/audit': 'Audit Logs',
  '/sync': 'Sync Center',
  '/users': 'Users',
  '/settings': 'Settings',
};

export function Navbar() {
  const { user, logout } = useAuthStore();
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const location = useLocation();
  const nav = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    if (searchOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [searchOpen]);

  // Resolve page title from current path
  const basePath = '/' + (location.pathname.split('/')[1] ?? 'dashboard');
  const pageTitle = PAGE_TITLES[basePath] ?? 'Overview';

  // User initials for avatar
  const initials = user?.fullName
    ?.split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() ?? '?';

  return (
    <header className="flex h-14 items-center justify-between border-b border-neutral-200 bg-white px-5">
      {/* Left: Sidebar toggle + divider + breadcrumbs */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={toggleSidebar}
          className="flex h-8 w-8 items-center justify-center rounded-md text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none"
          aria-label="Toggle sidebar"
          title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
        >
          <PanelLeft className="h-4.5 w-4.5" />
        </button>

        <div className="h-5 w-px bg-neutral-200" />

        <nav aria-label="Breadcrumbs" className="flex items-center gap-2 text-sm min-w-0">
          <NavLink
            to="/dashboard"
            className="truncate text-neutral-500 transition-colors hover:text-neutral-900"
          >
            Dashboard
          </NavLink>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-400 stroke-[2]" />
          <span className="truncate font-medium text-neutral-900">
            {pageTitle}
          </span>
        </nav>
      </div>

      {/* Right: Search, Notification Bell with dot, Avatar (message icon excluded as requested) */}
      <div className="flex items-center gap-2.5 shrink-0">
        {/* Search */}
        {searchOpen ? (
          <div className="flex items-center gap-2 rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 transition-all">
            <Search className="h-4 w-4 text-neutral-400" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-36 sm:w-52 bg-transparent text-sm text-neutral-800 placeholder:text-neutral-400 outline-none"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchOpen(false);
                }
              }}
              onBlur={() => {
                if (!searchQuery) setSearchOpen(false);
              }}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="text-neutral-400 hover:text-neutral-600"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ) : (
          <button
            onClick={() => setSearchOpen(true)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none"
            aria-label="Search"
          >
            <Search className="h-4.5 w-4.5" />
          </button>
        )}

        {/* Bell notification with dot */}
        <button
          className="relative flex h-8 w-8 items-center justify-center rounded-md text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none"
          aria-label="Notifications"
        >
          <Bell className="h-4.5 w-4.5" />
          <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-neutral-900 ring-2 ring-white" />
        </button>

        {/* User avatar dropdown */}
        <div ref={menuRef} className="relative ml-1">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0F5C6E] text-xs font-semibold text-white ring-1 ring-neutral-200 transition-all hover:ring-2 hover:ring-neutral-400 focus:outline-none"
          >
            {initials}
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-lg border border-neutral-200 bg-white py-1 shadow-lg shadow-neutral-900/5"
            >
              <div className="border-b border-neutral-100 px-3 py-2">
                <p className="truncate text-xs font-semibold text-neutral-800">{user?.fullName}</p>
                <p className="truncate text-[11px] text-neutral-400">{user?.role}</p>
              </div>
              {user?.role === 'ADMIN' && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    nav('/settings');
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-neutral-900"
                >
                  <Settings className="h-3.5 w-3.5 text-neutral-400" />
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
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-red-50 hover:text-red-600"
              >
                <LogOut className="h-3.5 w-3.5 text-neutral-400" />
                Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
