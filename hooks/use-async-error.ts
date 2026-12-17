'use client';

import { useCallback, useState } from 'react';

export function useAsyncError() {
  const [error, setError] = useState<Error | null>(null);

  if (error) {
    throw error;
  }

  return useCallback((err: unknown) => {
    setError(err instanceof Error ? err : new Error(String(err)));
  }, []);
}
