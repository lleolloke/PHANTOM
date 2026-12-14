interface SaveButtonProps {
  onSave: () => void;
}

export function SaveButton(props: SaveButtonProps) {
  return <button onClick={props.onSave}>Save</button>;
}

export function LazyButton() {
  return (
    <button
      onClick={() => {
        void import('./lazy-module');
      }}
    >
      Load lazy module
    </button>
  );
}
