import { fetch } from './local-client';

interface LocalClient {
  get(url: string): Promise<unknown>;
}

interface Props {
  fetch: (url: string) => void;
  alert: (message: string) => void;
  router: { push: (target: string) => void };
  axios: LocalClient;
  setOpen: (value: boolean) => void;
}

/**
 * Every identifier below shadows a well-known global, the axios import, or a
 * state setter. None of these calls may be reported as a real effect.
 */
export function ShadowedEffects({ fetch, alert, router, axios, setOpen }: Props) {
  return (
    <div>
      <button onClick={() => fetch('/api/props')}>Prop fetch</button>
      <button onClick={() => alert('hello')}>Local alert</button>
      <button onClick={() => router.push('/dashboard')}>Local router</button>
      <button onClick={() => axios.get('/api/shadowed')}>Shadowed axios</button>
      <button onClick={() => setOpen(true)}>Shadowed setter</button>
    </div>
  );
}

/**
 * Calls an imported `fetch` that shadows the global. It must not be reported as
 * an HTTP request even though the identifier is literally named `fetch`.
 */
export function ImportedFetch() {
  return (
    <div>
      <button onClick={() => fetch('/api/imported')}>Imported fetch</button>
    </div>
  );
}
