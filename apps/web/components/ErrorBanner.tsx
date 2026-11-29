'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { getErrorMessage } from '@/lib/api';

interface ErrorBannerProps {
  error: unknown;
  onRetry?: () => void;
}

export function ErrorBanner({ error, onRetry }: ErrorBannerProps) {
  if (!error) return null;
  return (
    <Alert
      severity="error"
      sx={{ mb: 3 }}
      action={
        onRetry ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            Retry
          </Button>
        ) : undefined
      }
    >
      <span className="text-sm font-medium">{getErrorMessage(error)}</span>
      <span className="mt-0.5 block text-xs opacity-75">
        The API may be offline. Existing data is unchanged.
      </span>
    </Alert>
  );
}
