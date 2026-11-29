'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { RotateCcw, TriangleAlert } from 'lucide-react';
import { useEffect } from 'react';

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('EnterpriseX render error:', error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-5">
      <div className="ex-card w-full max-w-lg p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
          <TriangleAlert size={25} />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Something interrupted this page</h1>
        <p className="mt-2 text-sm text-slate-500">
          Your data is safe. Try again, or return to the dashboard to continue working.
        </p>
        <Alert severity="info" sx={{ mt: 4, textAlign: 'left' }}>
          {error.message || 'An unexpected client error occurred.'}
        </Alert>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="contained" startIcon={<RotateCcw size={16} />} onClick={reset}>Try again</Button>
          <Button variant="outlined" href="/dashboard">Go to dashboard</Button>
        </div>
      </div>
    </main>
  );
}
