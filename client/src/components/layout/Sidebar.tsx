import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, ArrowDownToLine, Undo2, Boxes, BarChart3,
  ScrollText, Users, RefreshCw, X,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import logo from '../../assets/logo.png';

const MAIN_LINKS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['ADMIN', 'STAFF'] },
  { to: '/borrow', label: 'Borrow', icon: ArrowDownToLine, roles: ['ADMIN', 'STAFF'] },
  { to: '/returns', label: 'Returns', icon: Undo2, roles: ['ADMIN', 'STAFF'] },
  { to: '/inventory', label: 'Inventory', icon: Boxes, roles: ['ADMIN', 'STAFF'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, roles: ['ADMIN', 'STAFF'] },
];

const ADMIN_LINKS = [
  // { to: '/audit', label: 'Audit Logs', icon: ScrollText, roles: ['ADMIN'] },
  { to: '/sync', label: 'Sync Center', icon: RefreshCw, roles: ['ADMIN'] },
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
        `group relative flex items-center gap-3.5 rounded-full px-4 py-3 text-sm font-medium transition-all duration-200 ${
          isActive
            ? 'bg-[#0F5C6E] text-white font-semibold shadow-sm'
            : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={`h-5 w-5 shrink-0 transition-colors duration-200 ${
              isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-600'
            }`}
          />
          <span className="flex-1 truncate leading-none">{label}</span>
          {badge !== undefined && (
            <span
              className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${
                isActive
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-200 text-slate-700'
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
        className={`fixed inset-y-0 left-0 z-50 flex w-68 flex-col border-r border-slate-200/80 bg-white shadow-xs transition-transform duration-300 ease-in-out lg:relative lg:z-auto lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* ---- Header: Logo + Collapse ---- */}
        <div className="flex items-center justify-between px-5 pt-5 pb-2">
          <div className="flex items-center gap-3">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center">
              <img src={logo} alt="LabTrack Logo" className="h-full w-full object-contain" />
            </div>
            <div>
              <p className="text-base font-bold leading-tight text-slate-800">Natural</p>
              <p className="text-[12px] font-medium text-slate-400">Science Laboratory</p>
            </div>
          </div>
          <button
            onClick={toggleSidebar}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ---- Navigation ---- */}
        <div className="flex-1 overflow-y-auto px-3.5 pt-4">
          <div className="space-y-1">
            {mainLinks.map((l) => (
              <NavItem key={l.to} {...l} />
            ))}
          </div>

          {/* Admin Section */}
          {adminLinks.length > 0 && (
            <div className="mt-1 space-y-1">
              {adminLinks.map((l) => (
                <NavItem key={l.to} {...l} />
              ))}
            </div>
          )}
        </div>
      </nav>
    </>
  );
}
