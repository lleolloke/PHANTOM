import { useCallback } from 'react';

export function RefreshButton() {
  const refresh = useCallback(async () => {
    await fetch('/api/refresh', { method: 'POST' });
  }, []);

  return <button onClick={refresh}>Refresh</button>;
}
