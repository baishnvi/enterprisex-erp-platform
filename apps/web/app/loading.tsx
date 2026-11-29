export default function Loading() {
  return (
    <div className="min-h-screen bg-canvas p-6 sm:p-8">
      <div className="mx-auto max-w-[1600px] animate-pulse">
        <div className="h-8 w-64 rounded-lg bg-slate-200/80" />
        <div className="mt-3 h-4 w-96 max-w-full rounded bg-slate-200/60" />
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="ex-card h-36 p-5">
              <div className="h-10 w-10 rounded-xl bg-slate-200/80" />
              <div className="mt-5 h-3 w-24 rounded bg-slate-200/70" />
              <div className="mt-2 h-6 w-32 rounded bg-slate-200/80" />
            </div>
          ))}
        </div>
        <div className="ex-card mt-5 h-80 p-5">
          <div className="h-4 w-40 rounded bg-slate-200/80" />
          <div className="mt-6 h-[220px] rounded-xl bg-slate-100" />
        </div>
      </div>
    </div>
  );
}
