// SECURITY TEST DATA: every token-like value and PEM fragment in this fixture
// is deliberately fake. None of it grants access to any real service.
const ADMIN_TOKEN = 'sk-live-SUPERSECRET-1234567890';

export function SensitiveActions() {
  return (
    <section>
      <button
        data-token="ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345"
        onClick={() => {}}
      >
        Disabled action
      </button>
      <button
        onClick={() =>
          fetch('/api/admin?token=sk-live-SUPERSECRET-1234567890&limit=5', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer sk-live-SUPERSECRET-1234567890',
              'X-Api-Key': 'api-key-abcdefghijklmnop',
            },
            body: JSON.stringify({
              password: 'hunter2',
              client_secret: 'super-secret-value',
              note: 'keep this structural text',
            }),
          })
        }
      >
        Admin {ADMIN_TOKEN}
      </button>
      <button
        onClick={() =>
          fetch('/api/escaped', {
            body: JSON.stringify({ password: "prefix\"escapedsecret" }),
          })
        }
      >
        Escaped quote
      </button>
      <button
        onClick={() =>
          fetch('/api/cookies', {
            headers: {
              Cookie: 'sessionid=cookiesecret123',
              'Set-Cookie': 'token=setcookiesecret456',
              'X-Auth-Token': 'xauthsecret789',
            },
          })
        }
      >
        Session headers
      </button>
      <button
        onClick={() =>
          fetch('/api/pem', {
            body: '-----BEGIN PRIVATE KEY-----secretbody',
          })
        }
      >
        Partial key
      </button>
    </section>
  );
}
