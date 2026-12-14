import { useCallback } from 'react';

export function EmptyButton() {
  return (
    <button onClick={() => {}}>
      Save
    </button>
  );
}

export function CallbackButton() {
  const noop = useCallback(() => {}, []);

  return <button onClick={noop}>Cancel</button>;
}
