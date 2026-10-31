import type { RefObject } from 'react';
import { Settings, LogOut } from 'lucide-react';

interface NavbarAccountMenuProps {
  containerRef: RefObject<HTMLDivElement>;
  open: boolean;
  onToggle: () => void;
  initials: string;
  fullName?: string;
  role?: string;
  onSettings: () => void;
  onLogout: () => void | Promise<void>;
}

export function NavbarAccountMenu({
  containerRef, open, onToggle, initials, fullName, role, onSettings, onLogout,
}: NavbarAccountMenuProps) {
  return (
        <div ref={containerRef} className="relative ml-1">
          <button
            onClick={() => onToggle()}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="Account menu"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0F5C6E] text-xs font-semibold text-white ring-1 ring-neutral-200 transition-all hover:ring-2 hover:ring-neutral-400 focus:outline-none"
          >
            {initials}
          </button>

          {open && (
            <div
              role="menu"
              className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-2xl border border-neutral-200 bg-white py-1 shadow-lg shadow-neutral-900/5"
            >
              <div className="border-b border-neutral-100 px-3 py-2">
                <p className="truncate text-xs font-semibold text-neutral-800">{fullName}</p>
                <p className="truncate text-[11px] text-neutral-400">{role}</p>
              </div>
              <button
                role="menuitem"
                onClick={onSettings}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-neutral-900"
              >
                <Settings className="h-3.5 w-3.5 text-neutral-400" />
                Settings
              </button>
              <button
                role="menuitem"
                onClick={() => void onLogout()}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-red-50 hover:text-red-600"
              >
                <LogOut className="h-3.5 w-3.5 text-neutral-400" />
                Log out
              </button>
            </div>
          )}
        </div>
  );
}
