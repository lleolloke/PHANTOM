export interface Release {
  tag: string;
}

/**
 * Cross-file helper: PHANTOM follows this import from the click handler and
 * reports the POST request as the handler's effect.
 */
export async function publishRelease(tag: string): Promise<Release> {
  const response = await fetch('/api/releases', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag }),
  });

  if (!response.ok) {
    throw new Error(`Release failed: ${response.status}`);
  }

  return (await response.json()) as Release;
}
