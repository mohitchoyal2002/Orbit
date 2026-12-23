import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({ entryPoints: ['lib/android-app.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { androidAppAssociation, ANDROID_PACKAGE, ANDROID_CERTIFICATE_SHA256 } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

test('Android association is public on the two verified OrbitFlow app hosts only', async () => {
  for (const host of ['app.orbitflow.work', 'admin.orbitflow.work']) {
    const response = androidAppAssociation(new Request(`https://${host}/.well-known/assetlinks.json`));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.deepEqual(await response.json(), [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: [ANDROID_CERTIFICATE_SHA256] } }]);
  }
  const other = androidAppAssociation(new Request('https://www.orbitflow.work/.well-known/assetlinks.json', { headers: { 'x-orbit-site-host': 'app.orbitflow.work' } }));
  assert.deepEqual(await other.json(), []);
});

test('Android association does not intercept app authentication or other routes', async () => {
  assert.equal(androidAppAssociation(new Request('https://app.orbitflow.work/api/auth/google/callback')), null);
  assert.equal(androidAppAssociation(new Request('https://app.orbitflow.work/')), null);
  const head = androidAppAssociation(new Request('https://app.orbitflow.work/.well-known/assetlinks.json', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(androidAppAssociation(new Request('https://app.orbitflow.work/.well-known/assetlinks.json', { method: 'POST' })).status, 405);
});
