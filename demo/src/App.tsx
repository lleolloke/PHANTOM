import { useState } from 'react';
import { publishRelease } from './api/client';

export function ReleasePanel() {
  const [status, setStatus] = useState('Not published');

  async function handlePublish() {
    setStatus('Publishing...');
    const release = await publishRelease('v1.4.0');
    setStatus(`Published ${release.tag}`);
  }

  function handleArchive() {
    // TODO: connect this control to the archive endpoint.
  }

  return (
    <section>
      <h1>Release panel</h1>
      <p>{status}</p>

      <button onClick={handlePublish}>Publish release</button>
      <button onClick={handleArchive}>Archive project</button>
      <button onClick={() => setStatus('Not published')}>Reset status</button>
    </section>
  );
}
