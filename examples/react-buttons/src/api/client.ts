export interface Todo {
  id: number;
  title: string;
}

/**
 * Cross-file helper used by App.tsx. PHANTOM follows the import from the
 * click handler into this function and recognizes the fetch call.
 */
export async function loadTodos(): Promise<Todo[]> {
  const response = await fetch('/api/todos');
  if (!response.ok) {
    throw new Error(`Unable to load todos: ${response.status}`);
  }
  return (await response.json()) as Todo[];
}
