import type { Todo } from '../api/client';

export function TodoList({ todos }: { todos: Todo[] }) {
  if (todos.length === 0) {
    return <p>Nothing to do yet.</p>;
  }

  return (
    <ul>
      {todos.map((todo) => (
        <li key={todo.id}>{todo.title}</li>
      ))}
    </ul>
  );
}
