import { useState } from 'react';
import { loadTodos, type Todo } from './api/client';
import { TodoList } from './components/TodoList';

export function App() {
  const [todos, setTodos] = useState<Todo[]>([]);

  async function refresh() {
    setTodos(await loadTodos());
  }

  return (
    <main>
      <h1>Todos</h1>
      <button onClick={refresh}>Refresh from API</button>
      <button onClick={() => setTodos([])}>Clear list</button>
      <TodoList todos={todos} />
    </main>
  );
}
