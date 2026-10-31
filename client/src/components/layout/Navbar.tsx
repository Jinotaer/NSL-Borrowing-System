import { useNavigate, useLocation, NavLink } from 'react-router-dom';
import {
  PanelLeft, ChevronRight, Wifi, WifiOff,
  LayoutDashboard, ArrowDownToLine, Undo2, Boxes, BarChart3, Users, RefreshCw,
  ScrollText, Settings,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { useSyncStatus } from '../../hooks/useSyncStatus';
import { useQuery } from '@tanstack/react-query';
import { inventoryItemsApi, borrowingApi, qk } from '../../features/queries';
import type { InventoryItem, BorrowingTransaction } from '../../types';
import { useEffect, useRef, useState, useMemo } from 'react';
import { NavbarSearch } from './NavbarSearch';
import { NavbarNotifications } from './NavbarNotifications';
import { NavbarAccountMenu } from './NavbarAccountMenu';
import { cloudState } from './cloudState';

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

  // Connectivity status
  const { data: syncData, isError: syncIsError, error: syncError } = useSyncStatus();
  const statusCode = (syncError as { response?: { status?: number } } | null)?.response?.status;
  const localOk = !syncIsError || Boolean(statusCode);
  const cloud = cloudState(syncData, localOk);

  // Search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Notification state
  const [notifOpen, setNotifOpen] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const notifRef = useRef<HTMLDivElement>(null);

  // Account menu state
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setHighlightedIndex(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Query overdue borrowings for notifications
  const overdueQuery = useQuery({
    queryKey: qk.overdueTxns,
    queryFn: borrowingApi.overdue,
    refetchInterval: 30000,
  });

  // Query search results when search is open and query is non-empty
  const searchResultsQuery = useQuery({
    queryKey: ['navbar-search', debouncedQuery],
    queryFn: async () => {
      const q = debouncedQuery.trim();
      if (!q) return { items: [] as InventoryItem[], txns: [] as BorrowingTransaction[] };

      const [itemsRes, txnsRes] = await Promise.all([
        inventoryItemsApi.list({ search: q, limit: 6 }).catch(() => ({ items: [] as InventoryItem[], total: 0 })),
        borrowingApi.active().catch(() => [] as BorrowingTransaction[]),
      ]);

      const lower = q.toLowerCase();
      const matchedTxns = (txnsRes || [])
        .filter((t) =>
          t.transactionId.toLowerCase().includes(lower) ||
          t.borrower.fullName.toLowerCase().includes(lower) ||
          t.borrower.studentId.toLowerCase().includes(lower) ||
          t.item.name.toLowerCase().includes(lower) ||
          t.item.code.toLowerCase().includes(lower)
        )
        .slice(0, 5);

      return {
        items: itemsRes.items || [],
        txns: matchedTxns,
      };
    },
    enabled: searchOpen && debouncedQuery.length >= 1,
    staleTime: 5000,
  });

  // App pages matched by search query
  const matchedPages = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return [];
    const allPages = [
      { title: 'Dashboard', path: '/dashboard', desc: 'Operations overview and quick statistics', icon: LayoutDashboard },
      { title: 'Borrow', path: '/borrow', desc: 'Scan barcodes and issue items to borrowers', icon: ArrowDownToLine },
      { title: 'Returns', path: '/returns', desc: 'Check in returned units and record condition', icon: Undo2 },
      { title: 'Inventory', path: '/inventory', desc: 'Equipment and apparatus catalogs and units', icon: Boxes },
      { title: 'Reports', path: '/reports', desc: 'Borrowing trends, utilization and loss reports', icon: BarChart3 },
      { title: 'Settings', path: '/settings', desc: 'Personal preferences and system settings', icon: Settings },
      ...(user?.role === 'ADMIN' ? [
        { title: 'Sync Center', path: '/sync', desc: 'Cloud synchronization status and configuration', icon: RefreshCw },
        { title: 'Users', path: '/users', desc: 'Staff and administrative accounts', icon: Users },
        { title: 'Audit Logs', path: '/audit', desc: 'Security and administrative audit history', icon: ScrollText },
      ] : []),
    ];
    return allPages.filter((p) => p.title.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q) || p.path.includes(q));
  }, [debouncedQuery, user?.role]);

  // Flattened searchable list for keyboard navigation
  const flatResults = useMemo(() => {
    const items = searchResultsQuery.data?.items ?? [];
    const txns = searchResultsQuery.data?.txns ?? [];
    const list: Array<{ type: 'page' | 'item' | 'txn'; data: any }> = [];
    matchedPages.forEach((p) => list.push({ type: 'page', data: p }));
    items.forEach((item) => list.push({ type: 'item', data: item }));
    txns.forEach((txn) => list.push({ type: 'txn', data: txn }));
    return list;
  }, [matchedPages, searchResultsQuery.data]);

  // Active notifications (filter out dismissed items)
  const activeOverdue = useMemo(() => {
    return (overdueQuery.data ?? []).filter((t) => !dismissedIds.has(t.transactionId));
  }, [overdueQuery.data, dismissedIds]);

  const hasSyncIssue = Boolean(syncData?.lastError && !dismissedIds.has('sync-error'));
  const totalNotifications = activeOverdue.length + (hasSyncIssue ? 1 : 0);

  // Global keyboard shortcut: Ctrl+K / Cmd+K or "/" to open search
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 50);
      } else if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 50);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  // Close menus on outside click or Escape
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (searchOpen && searchContainerRef.current && !searchContainerRef.current.contains(target)) {
        if (!searchQuery) {
          setSearchOpen(false);
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setNotifOpen(false);
        setSearchOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, notifOpen, searchOpen, searchQuery]);

  // Close on route change
  useEffect(() => {
    setMenuOpen(false);
    setNotifOpen(false);
    setSearchOpen(false);
    setSearchQuery('');
  }, [location.pathname]);

  // Focus input when opened
  useEffect(() => {
    if (searchOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [searchOpen]);

  // Handle keyboard navigation in search results
  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((i) => Math.min(i + 1, Math.max(0, flatResults.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flatResults.length > 0 && flatResults[highlightedIndex]) {
        selectResult(flatResults[highlightedIndex]);
      } else if (searchQuery.trim()) {
        nav(`/inventory?search=${encodeURIComponent(searchQuery.trim())}`);
        setSearchOpen(false);
      }
    }
  };

  const selectResult = (result: { type: 'page' | 'item' | 'txn'; data: any }) => {
    if (result.type === 'page') {
      nav(result.data.path);
    } else if (result.type === 'item') {
      nav(`/inventory?search=${encodeURIComponent(result.data.code)}`);
    } else if (result.type === 'txn') {
      nav(`/borrow/${result.data.transactionId}`);
    }
    setSearchOpen(false);
    setSearchQuery('');
  };

  const dismissAllNotifications = () => {
    const ids = new Set(dismissedIds);
    activeOverdue.forEach((t) => ids.add(t.transactionId));
    if (hasSyncIssue) ids.add('sync-error');
    setDismissedIds(ids);
  };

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
    <header className="relative flex h-14 items-center justify-between border-b border-neutral-200 bg-white px-5">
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

      {/* Right: Connectivity status + Search + Notification Bell + Avatar */}
      <div className="flex items-center gap-3 shrink-0">
        {/* Status: LOCAL SERVICE & CLOUD SYNC only */}
        <div className="hidden lg:flex items-center gap-3.5 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5">
            {localOk ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-red-700" aria-hidden />
            )}
            <span className="text-slate-500">LOCAL SERVICE</span>
            <strong className={localOk ? 'text-emerald-800' : 'text-red-800'}>
              {localOk ? 'Operational' : 'Unreachable'}
            </strong>
          </span>

          <span className="inline-flex items-center gap-1.5">
            {cloud.icon}
            <span className="text-slate-500">CLOUD SYNC</span>
            <strong className={cloud.className}>{cloud.label}</strong>
          </span>
        </div>

        <div className="hidden lg:block h-4 w-px bg-neutral-200" />

        {/* Global Search */}
        <NavbarSearch
          containerRef={searchContainerRef}
          inputRef={searchInputRef}
          open={searchOpen}
          onOpenChange={setSearchOpen}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onKeyDown={handleSearchKeyDown}
          debouncedQuery={debouncedQuery}
          results={searchResultsQuery}
          flatResults={flatResults}
          matchedPages={matchedPages}
          onSelect={selectResult}
          onSearchInventory={(q) => {
            nav(`/inventory?search=${encodeURIComponent(q)}`);
            setSearchOpen(false);
          }}
        />

        {/* Notifications (Bell) */}
        <NavbarNotifications
          containerRef={notifRef}
          open={notifOpen}
          onToggle={() => setNotifOpen((v) => !v)}
          total={totalNotifications}
          hasSyncIssue={hasSyncIssue}
          syncError={syncData?.lastError}
          overdue={activeOverdue}
          onDismissAll={dismissAllNotifications}
          onNavigate={(path) => {
            nav(path);
            setNotifOpen(false);
          }}
        />

        {/* User avatar dropdown */}
        <NavbarAccountMenu
          containerRef={menuRef}
          open={menuOpen}
          onToggle={() => setMenuOpen((v) => !v)}
          initials={initials}
          fullName={user?.fullName}
          role={user?.role}
          onSettings={() => {
            setMenuOpen(false);
            nav('/settings');
          }}
          onLogout={async () => {
            setMenuOpen(false);
            await logout();
            nav('/login');
          }}
        />
      </div>
    </header>
  );
}

