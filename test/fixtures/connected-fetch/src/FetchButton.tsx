import { useState } from 'react';

export function FetchButton() {
  const [todos, setTodos] = useState<string[]>([]);

  async function loadTodos() {
    const response = await fetch('/api/todos');
    const data = (await response.json()) as string[];
    setTodos(data);
  }

  return (
    <div>
      <button onClick={loadTodos}>Load todos</button>
    </div>
  );
}
