import { useCallback, useState } from 'react';
import { fetchSuggestions, saveDraft, saveDraft as persistDraft } from './api/client';

interface FieldsProps {
  onEnter: () => void;
}

export function Fields(props: FieldsProps) {
  const [value, setValue] = useState('');

  const handleFocus = useCallback(async () => {
    await fetchSuggestions(value);
  }, [value]);

  const handleInput = () => fetchSuggestions(value);

  return (
    <form onSubmit={() => saveDraft(value)}>
      <input value={value} onChange={(event) => setValue(event.target.value)} />
      <input onInput={handleInput} />
      <input onKeyDown={() => router.push('/next')} />
      <input onKeyUp={() => {}} />
      <input onBlur={persistDraft} />
      <input onFocus={handleFocus} />
      <div onMouseEnter={props.onEnter}>Hover me</div>
      <div onMouseLeave={() => console.log('left')}>Leave me</div>
      <TextField onPointerDown={() => setValue('')} />
      <TextField onPointerUp={persistDraft} />
    </form>
  );
}
