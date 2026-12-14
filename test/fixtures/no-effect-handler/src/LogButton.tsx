export function LogButton() {
  return <button onClick={() => console.log('clicked')}>Log click</button>;
}

export function ComputeOnlyButton() {
  return (
    <button
      onClick={() => {
        const total = 1 + 2;
        return total;
      }}
    >
      Compute
    </button>
  );
}
