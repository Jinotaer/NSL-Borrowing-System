import { Outlet } from 'react-router-dom';
import labIllustration from '../assets/icon.png';
import { Toaster } from '../components/feedback/Toaster';

// Shared frame for the public account screens. The left panel and decorative
// arcs are intentionally identical on login, registration and first-run setup
// so the pages read as one flow; each route supplies only the card contents.
export function AuthLayout() {
  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-white font-sans selection:bg-emerald-500/20 selection:text-emerald-900">
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        {/* =========================================
            LEFT COLUMN: Pure White Background with Large Solid Green Curved Circle
           ========================================= */}
        <div className="relative flex min-h-[460px] w-full flex-col justify-between overflow-hidden bg-[#F8FAFC] p-6 sm:p-10 lg:min-h-screen lg:w-1/2 lg:p-12">
          {/* Decorative Background Arcs — Left Column */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {/* Top-left dashed arc */}
            <circle
              cx="-60"
              cy="-40"
              r="260"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1.5"
              strokeDasharray="8 6"
              opacity="0.5"
            />
            <circle
              cx="-60"
              cy="-40"
              r="320"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1"
              strokeDasharray="4 8"
              opacity="0.35"
            />
            {/* Bottom-right dotted arc */}
            <circle
              cx="100%"
              cy="100%"
              r="200"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1.5"
              strokeDasharray="3 6"
              opacity="0.4"
            />
            <circle
              cx="100%"
              cy="100%"
              r="280"
              fill="none"
              stroke="#80cbc4"
              strokeWidth="1"
              strokeDasharray="6 10"
              opacity="0.25"
            />
            {/* Small accent dots */}
            <circle cx="15%" cy="85%" r="3" fill="#80cbc4" opacity="0.3" />
            <circle cx="80%" cy="12%" r="4" fill="#b2dfdb" opacity="0.35" />
            <circle cx="90%" cy="25%" r="2.5" fill="#80cbc4" opacity="0.25" />
          </svg>

          {/* Center Illustration with Solid Green Organic Curved Backdrop */}
          <div className="relative z-10 my-auto flex items-center justify-center py-6 sm:py-10">
            <div className="relative flex w-full max-w-[380px] items-center justify-center sm:max-w-[420px] lg:max-w-[460px] xl:max-w-[500px]">
              {/* Center Illustration */}
              <img
                src={labIllustration}
                alt="Laboratory Scientist with DNA Helix and Specimens"
                className="relative z-10 mx-auto h-auto w-full select-none object-contain"
                draggable={false}
              />
            </div>
          </div>
        </div>

        {/* =========================================
            RIGHT COLUMN: Clean account card
           ========================================= */}
        <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-[#F8FAFC] p-6 sm:p-10 lg:w-1/2 lg:p-14 xl:p-20">
          {/* Decorative Background Arcs — Right Column */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {/* Top-right dashed arc */}
            <circle
              cx="110%"
              cy="-80"
              r="300"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1.5"
              strokeDasharray="8 6"
              opacity="0.45"
            />
            <circle
              cx="110%"
              cy="-80"
              r="380"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1"
              strokeDasharray="4 10"
              opacity="0.3"
            />
            {/* Bottom-left dotted arc */}
            <circle
              cx="-40"
              cy="110%"
              r="220"
              fill="none"
              stroke="#80cbc4"
              strokeWidth="1.5"
              strokeDasharray="3 6"
              opacity="0.35"
            />
            <circle
              cx="-40"
              cy="110%"
              r="300"
              fill="none"
              stroke="#b2dfdb"
              strokeWidth="1"
              strokeDasharray="6 8"
              opacity="0.2"
            />
            {/* Small accent dots */}
            <circle cx="20%" cy="15%" r="3" fill="#80cbc4" opacity="0.3" />
            <circle cx="85%" cy="80%" r="4" fill="#b2dfdb" opacity="0.3" />
            <circle cx="10%" cy="70%" r="2.5" fill="#80cbc4" opacity="0.2" />
          </svg>

          {/* Main Form Content Container — Floating Card */}
          <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 sm:p-10">
            <Outlet />
          </div>
        </div>
      </div>

      <Toaster />
    </div>
  );
}
