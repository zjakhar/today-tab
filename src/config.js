// App registration IDs. These are public identifiers, not secrets: every installed copy of the
// extension can read them. Never put a client *secret* in this extension.

// Microsoft Entra app registration (SPA platform, personal accounts only).
// Redirect URI registered there: https://pmmgcjljfemnhpkjhfankdmeckbbmlck.chromiumapp.org/
// and, for the Web Store build: https://ciklpmjhppeglepeemdhlipcpoenhjjj.chromiumapp.org/
export const OUTLOOK_CLIENT_ID = "fc963d8d-7a33-4a3e-bff8-42e297cdb19d";

// The Google client ID lives in manifest.json (oauth2.client_id), where chrome.identity reads it.
