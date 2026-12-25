import { createHash, randomBytes } from 'node:crypto';

export const googleEnv = {
  ORBIT_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
  ORBIT_GOOGLE_CLIENT_SECRET: 'local-test-only',
  ORBIT_RATE_LIMIT_SALT: 'synthetic-test-salt-not-production',
};

/** Stores a Google session in the test database and returns the headers of a browser signed in with it. */
export function signedIn(sqlite, email, id, host = 'www.orbitflow.work') {
  const token = randomBytes(32).toString('base64url');
  sqlite.prepare('INSERT INTO google_auth_sessions(id,user_id,email,origin,created_at,expires_at) VALUES(?,?,?,?,1,?)')
    .run(createHash('sha256').update(token).digest('base64url'), id, email, `https://${host}`, Number.MAX_SAFE_INTEGER);
  return new Headers({ cookie: `__Host-orbitflow_session=${token}`, 'x-orbit-site-host': host });
}
