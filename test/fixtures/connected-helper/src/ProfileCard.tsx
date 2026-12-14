import { getProfile } from './api/client';

export function ProfileCard() {
  const handleRefresh = async () => {
    await getProfile('42');
  };

  return <button onClick={handleRefresh}>Refresh profile</button>;
}
