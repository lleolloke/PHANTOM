export function TodoList() {
  const loadTodos = () => fetch('/api/todos');
  const loadUser = () => fetch('/api/users/7');

  return (
    <div>
      <button onClick={loadTodos}>Load todos</button>
      <button onClick={loadUser}>Load user</button>
    </div>
  );
}
