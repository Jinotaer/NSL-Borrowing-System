import { LabTrackHero } from '../../components/illustration/LabTrackHero';

/**
 * Dev-only showcase for the interactive illustration. The route is added to
 * the router only while Vite is in development, so this page and its raw SVG
 * import never enter a production bundle.
 */
export function HeroPreviewPage() {
  return (
    <main className="min-h-screen bg-paper px-4 py-8 text-ink sm:px-6 lg:px-10">
      <div className="mx-auto max-w-4xl">
        <header className="mb-6">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-lab-600">
            LabTrack / Component preview
          </p>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Interactive laboratory bench
            </h1>
            <span className="rounded-full border border-slate-200 bg-white px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">
              4:3 · inline SVG
            </span>
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
            Hover or focus an object to identify it, then click or press Enter to read its
            note. The panel below is demonstration copy only — the artwork contains no live
            inventory, barcode, or availability data.
          </p>
        </header>

        <LabTrackHero />

        <p className="mt-4 font-mono text-[10px] leading-relaxed text-slate-400">
          Dev-only route. Remove or gate `/illustration` before shipping if you do not want a
          component showcase in the deployed router.
        </p>
      </div>
    </main>
  );
}
