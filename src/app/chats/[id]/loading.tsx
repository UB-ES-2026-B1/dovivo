/** Skeleton while a chat loads (US-22.F2). */
export default function Loading() {
  return (
    <main
      className="container mx-auto max-w-3xl px-4 py-6 sm:py-10"
      aria-busy="true"
      aria-label="Loading the chat"
    >
      <div className="h-5 w-24 animate-pulse rounded bg-slate-200" />
      <div className="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="size-14 animate-pulse rounded-lg bg-slate-200" />
        <div className="flex-1 space-y-2">
          <div className="h-5 w-1/2 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-1/4 animate-pulse rounded bg-slate-200" />
        </div>
      </div>
      <div className="mt-4 h-[50vh] animate-pulse rounded-xl bg-slate-100" />
    </main>
  );
}
