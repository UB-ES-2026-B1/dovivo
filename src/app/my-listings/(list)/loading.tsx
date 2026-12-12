/** Skeleton while "My listings" loads (US-19.F1). */
export default function Loading() {
  return (
    <main
      className="container mx-auto max-w-4xl px-4 py-10"
      aria-busy="true"
      aria-label="Loading your listings"
    >
      <div className="h-9 w-48 animate-pulse rounded bg-slate-200" />
      <ul className="mt-8 space-y-4">
        {[0, 1, 2].map((i) => (
          <li
            key={i}
            className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row"
          >
            <div className="aspect-[3/2] animate-pulse rounded-lg bg-slate-200 sm:w-44" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-20 animate-pulse rounded-full bg-slate-200" />
              <div className="h-6 w-2/3 animate-pulse rounded bg-slate-200" />
              <div className="h-5 w-1/3 animate-pulse rounded bg-slate-200" />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
