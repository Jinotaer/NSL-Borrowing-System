import { useNavigate, useLocation, NavLink } from 'react-router-dom';
import {
  Search, Bell, PanelLeft, ChevronRight, Settings, LogOut, X, Wifi, WifiOff,
  Cloud, CloudOff, AlertTriangle, CheckCircle2, Clock, ArrowRight,
  LayoutDashboard, ArrowDownToLine, Undo2, Boxes, BarChart3, Users, RefreshCw,
  ScrollText, Loader2,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { useSyncStatus } from '../../hooks/useSyncStatus';
import { useQuery } from '@tanstack/react-query';
import { inventoryItemsApi, borrowingApi, qk } from '../../features/queries';
import type { InventoryItem, BorrowingTransaction } from '../../types';
import { useEffect, useRef, useState, useMemo } from 'react';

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
        <div ref={searchContainerRef} className="relative">
          {searchOpen ? (
            <div className="flex items-center gap-2 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 shadow-sm transition-all focus-within:border-[#0F5C6E] focus-within:ring-1 focus-within:ring-[#0F5C6E]">
              <Search className="h-4 w-4 shrink-0 text-neutral-400" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search items, loans, pages... (Ctrl+K)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                className="w-48 sm:w-72 bg-transparent text-sm text-neutral-800 placeholder:text-neutral-400 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="rounded p-0.5 text-neutral-400 hover:text-neutral-600 focus:outline-none"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none"
              aria-label="Search"
              title="Search items, loans, pages (Ctrl+K)"
            >
              <Search className="h-4.5 w-4.5" />
            </button>
          )}

          {/* Search Results Dropdown */}
          {searchOpen && debouncedQuery.length >= 1 && (
            <div
              className="absolute right-0 top-full z-50 mt-2 w-80 sm:w-[460px] max-h-[460px] overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-2 shadow-xl shadow-neutral-900/10"
              role="listbox"
            >
              {searchResultsQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F5C6E]" />
                  <span>Searching laboratory records…</span>
                </div>
              ) : flatResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  <p className="font-medium text-slate-700">No direct matches for &ldquo;{debouncedQuery}&rdquo;</p>
                  <button
                    type="button"
                    onClick={() => {
                      nav(`/inventory?search=${encodeURIComponent(debouncedQuery)}`);
                      setSearchOpen(false);
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-neutral-100 px-3 py-1.5 font-semibold text-[#0F5C6E] hover:bg-neutral-200/80 transition-colors"
                  >
                    <span>Search inventory table</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Matching Pages */}
                  {matchedPages.length > 0 && (
                    <div>
                      <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Pages</p>
                      <div className="space-y-0.5">
                        {matchedPages.map((p) => {
                          const Icon = p.icon;
                          return (
                            <button
                              key={p.path}
                              type="button"
                              onClick={() => selectResult({ type: 'page', data: p })}
                              className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-neutral-100"
                            >
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-[#0F5C6E]">
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-neutral-900">{p.title}</p>
                                <p className="truncate text-[11px] text-slate-500">{p.desc}</p>
                              </div>
                              <ArrowRight className="h-3.5 w-3.5 text-neutral-400" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Matching Inventory Items */}
                  {(searchResultsQuery.data?.items ?? []).length > 0 && (
                    <div>
                      <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Inventory Items
                      </p>
                      <div className="space-y-0.5">
                        {searchResultsQuery.data!.items.map((item) => (
                          <button
                            key={item.unitId || item.code}
                            type="button"
                            onClick={() => selectResult({ type: 'item', data: item })}
                            className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-neutral-100"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-xs font-semibold text-neutral-900">{item.name}</span>
                                <span className="font-mono text-[11px] font-medium text-slate-500 tnum">
                                  {item.code}
                                </span>
                              </div>
                              <p className="truncate text-[11px] text-slate-400">
                                {item.itemKind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'} &middot; {item.catalogCode}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                item.status === 'AVAILABLE'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : item.status === 'BORROWED'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {item.status}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Matching Borrowings */}
                  {(searchResultsQuery.data?.txns ?? []).length > 0 && (
                    <div>
                      <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Borrowings &amp; Loans
                      </p>
                      <div className="space-y-0.5">
                        {searchResultsQuery.data!.txns.map((t) => (
                          <button
                            key={t.transactionId}
                            type="button"
                            onClick={() => selectResult({ type: 'txn', data: t })}
                            className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-neutral-100"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-[#0F5C6E] tnum">
                                  {t.transactionId}
                                </span>
                                <span className="truncate text-xs font-medium text-neutral-800">
                                  {t.borrower.fullName}
                                </span>
                              </div>
                              <p className="truncate text-[11px] text-slate-400">
                                {t.item.name} ({t.item.code})
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                t.status === 'ACTIVE' && new Date(t.expectedReturnAt).getTime() < Date.now()
                                  ? 'bg-red-50 text-red-700'
                                  : t.status === 'ACTIVE'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-blue-50 text-blue-700'
                              }`}
                            >
                              {t.status === 'ACTIVE' && new Date(t.expectedReturnAt).getTime() < Date.now()
                                ? 'Overdue'
                                : t.status === 'ACTIVE'
                                  ? 'Active'
                                  : 'Returned'}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Search footer */}
              <div className="mt-2 flex items-center justify-between border-t border-neutral-100 px-2.5 pt-2 text-[11px] text-slate-400">
                <span>Press ↵ to select</span>
                <span>ESC to close</span>
              </div>
            </div>
          )}
        </div>

        {/* Notifications (Bell) */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            aria-haspopup="dialog"
            aria-expanded={notifOpen}
            aria-label="Notifications"
            className="relative flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none"
            title={totalNotifications > 0 ? `${totalNotifications} active alert${totalNotifications > 1 ? 's' : ''}` : 'Notifications'}
          >
            <Bell className="h-4.5 w-4.5" />
            {totalNotifications > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                {totalNotifications > 9 ? '9+' : totalNotifications}
              </span>
            )}
          </button>

          {/* Notifications Dropdown Panel */}
          {notifOpen && (
            <div
              className="absolute right-0 top-full z-50 mt-2 w-80 sm:w-96 rounded-2xl border border-neutral-200 bg-white shadow-xl shadow-neutral-900/10 overflow-hidden"
              role="dialog"
              aria-label="Notifications Panel"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-neutral-900">Notifications</span>
                  {totalNotifications > 0 ? (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                      {totalNotifications} active
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      Up to date
                    </span>
                  )}
                </div>
                {totalNotifications > 0 && (
                  <button
                    type="button"
                    onClick={dismissAllNotifications}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {/* Notification List */}
              <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100">
                {/* Cloud Sync Alert */}
                {hasSyncIssue && (
                  <div className="flex items-start gap-3 p-3.5 bg-amber-50/50 hover:bg-amber-50 transition-colors">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                      <CloudOff className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="font-semibold text-amber-900">Cloud Sync Warning</p>
                      <p className="mt-0.5 text-amber-800 line-clamp-2">{syncData?.lastError}</p>
                      <button
                        type="button"
                        onClick={() => {
                          nav('/sync');
                          setNotifOpen(false);
                        }}
                        className="mt-1.5 font-semibold text-[#0F5C6E] hover:underline"
                      >
                        Open Sync Center &rarr;
                      </button>
                    </div>
                  </div>
                )}

                {/* Overdue Borrowings */}
                {activeOverdue.length > 0 ? (
                  activeOverdue.map((t) => (
                    <div
                      key={t.transactionId}
                      className="group flex items-start gap-3 p-3.5 transition-colors hover:bg-neutral-50"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 mt-0.5">
                        <Clock className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1 text-xs">
                        <div className="flex items-center justify-between gap-1">
                          <p className="truncate font-semibold text-neutral-900">{t.item.name}</p>
                          <span className="font-mono text-[10px] font-semibold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                            OVERDUE
                          </span>
                        </div>
                        <p className="mt-0.5 text-neutral-600">
                          Borrowed by <span className="font-medium text-neutral-800">{t.borrower.fullName}</span>{' '}
                          <span className="text-neutral-400 font-mono">({t.borrower.studentId})</span>
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500 flex items-center gap-1">
                          <span>Due:</span>
                          <span className="font-medium text-slate-700">
                            {new Date(t.expectedReturnAt).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </span>
                        </p>
                        <div className="mt-2 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              nav(`/borrow/${t.transactionId}`);
                              setNotifOpen(false);
                            }}
                            className="font-semibold text-[#0F5C6E] hover:underline"
                          >
                            View Loan
                          </button>
                          <span className="text-slate-300">&middot;</span>
                          <button
                            type="button"
                            onClick={() => {
                              nav(`/returns/${t.transactionId}`);
                              setNotifOpen(false);
                            }}
                            className="font-medium text-slate-600 hover:text-slate-900"
                          >
                            Return Desk
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  !hasSyncIssue && (
                    <div className="py-8 px-4 text-center">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 mb-2">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                      <p className="text-xs font-semibold text-neutral-900">All caught up</p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        No overdue borrowings or urgent system notifications.
                      </p>
                    </div>
                  )
                )}
              </div>

              {/* Footer */}
              <div className="border-t border-neutral-100 bg-neutral-50 px-4 py-2.5 text-center">
                <button
                  type="button"
                  onClick={() => {
                    nav('/returns');
                    setNotifOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C6E] hover:underline"
                >
                  <span>Go to Returns Desk</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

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
              className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-2xl border border-neutral-200 bg-white py-1 shadow-lg shadow-neutral-900/5"
            >
              <div className="border-b border-neutral-100 px-3 py-2">
                <p className="truncate text-xs font-semibold text-neutral-800">{user?.fullName}</p>
                <p className="truncate text-[11px] text-neutral-400">{user?.role}</p>
              </div>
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

function cloudState(
  data: ReturnType<typeof useSyncStatus>['data'],
  localOk: boolean,
): { label: string; className: string; icon: React.ReactNode } {
  if (!localOk) {
    return {
      label: 'Unknown',
      className: 'text-slate-600',
      icon: <CloudOff className="h-3.5 w-3.5 text-slate-500" aria-hidden />,
    };
  }
  if (!data?.configured) {
    return {
      label: 'Not configured',
      className: 'text-slate-600',
      icon: <CloudOff className="h-3.5 w-3.5 text-slate-500" aria-hidden />,
    };
  }
  if (!data.enabled) {
    return {
      label: 'Paused',
      className: 'text-slate-700',
      icon: <CloudOff className="h-3.5 w-3.5 text-slate-500" aria-hidden />,
    };
  }
  if (data.online) {
    return {
      label: data.syncing ? 'Syncing' : 'Online',
      className: 'text-emerald-800',
      icon: <Cloud className="h-3.5 w-3.5 text-emerald-700" aria-hidden />,
    };
  }
  return {
    label: 'Offline',
    className: 'text-amber-800',
    icon: <CloudOff className="h-3.5 w-3.5 text-amber-700" aria-hidden />,
  };
}
