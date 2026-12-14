import axios from 'axios';
import api from 'axios';
import { post as createPost } from 'axios';

const ITEMS_URL = '/api/items';

export function ApiActions() {
  return (
    <div>
      <button onClick={() => api.get(ITEMS_URL)}>List</button>
      <button onClick={() => createPost('/api/items', { name: 'x' })}>Create</button>
      <button onClick={() => axios.delete('/api/items/1')}>Delete</button>
      <button onClick={() => axios.request({ url: '/api/items/1', method: 'PUT' })}>
        Update
      </button>
      <button onClick={() => fetch('/api/items', { method: 'POST', body: '{}' })}>
        Fetch create
      </button>
      <button onClick={() => window.fetch('/api/todos')}>Window fetch</button>
      <button onClick={() => router.push('/dashboard')}>Go</button>
      <button onClick={() => alert('Hello')}>Alert</button>
      <button onClick={() => fetch('/api/constants')}>Constant URL</button>
    </div>
  );
}
