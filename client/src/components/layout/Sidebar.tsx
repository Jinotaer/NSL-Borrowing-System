import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, ArrowDownToLine, Undo2, Boxes, BarChart3,
  ScrollText, Users, RefreshCw, X, Wrench, Settings, CalendarDays, FlaskConical, DatabaseBackup,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import logo from '../../assets/logo.png';

const MAIN_LINKS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['ADMIN', 'STAFF'] },
  { to: '/borrow', label: 'Borrow', icon: ArrowDownToLine, roles: ['ADMIN', 'STAFF'] },
  { to: '/returns', label: 'Returns', icon: Undo2, roles: ['ADMIN', 'STAFF'] },
  { to: '/chemical-usage', label: 'Chemical Usage', icon: FlaskConical, roles: ['ADMIN', 'STAFF'] },
  { to: '/inventory', label: 'Inventory', icon: Boxes, roles: ['ADMIN', 'STAFF'] },
  { to: '/semesters', label: 'Semesters', icon: CalendarDays, roles: ['ADMIN', 'STAFF'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, roles: ['ADMIN', 'STAFF'] },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ['ADMIN', 'STAFF'] },
];

const ADMIN_LINKS = [
  // { to: '/audit', label: 'Audit Logs', icon: ScrollText, roles: ['ADMIN'] },
  { to: '/sync', label: 'Sync Center', icon: RefreshCw, roles: ['ADMIN'] },
  { to: '/backup', label: 'Backup & Restore', icon: DatabaseBackup, roles: ['ADMIN'] },
  { to: '/users', label: 'Users', icon: Users, roles: ['ADMIN'] },
];

function NavItem({
  to,
  label,
  icon: Icon,
  badge,
}: {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
}) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `group flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 ${
          isActive
            ? 'bg-[#0F5C6E] font-semibold text-white'
            : 'font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={`h-4 w-4 shrink-0 ${
              isActive ? 'text-white' : 'text-neutral-400 group-hover:text-neutral-600'
            }`}
          />
          <span className="flex-1 truncate">{label}</span>
          {badge !== undefined && (
            <span
              className={`flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold ${
                isActive
                  ? 'bg-neutral-300/60 text-neutral-700'
                  : 'bg-neutral-200/60 text-neutral-500'
              }`}
            >
              {badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

export function Sidebar() {
  const { user } = useAuthStore();
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const role = user?.role;

  const mainLinks = MAIN_LINKS.filter((l) => role && l.roles.includes(role));
  const adminLinks = ADMIN_LINKS.filter((l) => role && l.roles.includes(role));

  return (
    <>
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/20 backdrop-blur-sm lg:hidden"
          onClick={toggleSidebar}
        />
      )}

      <nav
        aria-label="Primary"
        className={`fixed inset-y-0 left-0 z-50 flex h-full min-h-0 w-64 flex-col border-r border-neutral-200 bg-[#FAFAFA] transition-all duration-300 ease-in-out lg:static lg:z-auto ${
          sidebarOpen ? 'translate-x-0 lg:ml-0' : '-translate-x-full lg:-ml-64'
        }`}
      >
        {/* ---- Header: Logo + Close ---- */}
        <div className="flex shrink-0 items-center justify-between px-4 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-15 w-15 shrink-0 items-center justify-center">
              <img src={logo} alt="LabTrack Logo" className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold leading-tight text-neutral-900">Natural</p>
              <p className="truncate text-[11px] font-medium leading-tight text-neutral-400">Science Laboratory</p>
            </div>
          </div>
          <button
            onClick={toggleSidebar}
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-200/70 hover:text-neutral-600 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ---- Navigation ---- */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-2">
          <div className="space-y-0.5">
            {mainLinks.map((l) => (
              <NavItem key={l.to} {...l} />
            ))}
          </div>

          {/* Admin Section */}
          {adminLinks.length > 0 && (
            <div className="mt-6">
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Admin
              </p>
              <div className="space-y-0.5">
                {adminLinks.map((l) => (
                  <NavItem key={l.to} {...l} />
                ))}
              </div>
            </div>
          )}
        </div>
      </nav>
    </>
  );
}
