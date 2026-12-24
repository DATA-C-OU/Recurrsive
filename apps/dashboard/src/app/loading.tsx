import { TabTitle } from '@/components/tab-title';

/** What every page shows while it loads: its header and a few neutral lines, not the layout of one page in particular. */
export default function Loading() {
  return (
    <div className="flex min-h-screen animate-fade-in-up flex-col" role="status" aria-live="polite">
      <TabTitle title="Loading" />
      <span className="sr-only">Loading…</span>
      <div className="px-6 pt-6 max-sm:px-4 max-sm:pt-5">
        <div className="skeleton h-7 w-48" />
        <div className="skeleton mt-2 h-4 w-72 max-w-full" />
      </div>
      <div className="flex-1 space-y-4 p-6 max-sm:p-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="card space-y-3 p-5">
            <div className="skeleton h-5 w-40" />
            <div className="skeleton h-4 w-full" />
            <div className="skeleton h-4 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  );
}
