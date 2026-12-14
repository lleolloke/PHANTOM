export async function fetchSuggestions(query: string) {
  return fetch(`/api/suggestions?q=${query}`);
}

export async function saveDraft(value: string) {
  return fetch('/api/drafts', { method: 'POST', body: value });
}
