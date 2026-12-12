/** Skeleton while "My chats" loads (US-22.F1). */
export default function Loading() {
  return (
    <main
      className="container mx-auto max-w-3xl px-4 py-10"
      aria-busy="true"
      aria-label="Loading your chats"
    >
      <div className="mb-6 h-9 w-40 animate-pulse rounded bg-slate-200" />
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex gap-4 p-4">
            <div className="size-16 animate-pulse rounded-lg bg-slate-200 sm:w-24" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
              <div className="h-4 w-1/3 animate-pulse rounded bg-slate-200" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-slate-200" />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
