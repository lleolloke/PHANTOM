export function WorkingButton() {
  return <button onClick={() => fetch('/api/working')}>Working</button>;
}
