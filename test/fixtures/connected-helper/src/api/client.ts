export async function getProfile(userId: string) {
  const response = await fetch(`/api/users/${userId}`);
  return response.json();
}
