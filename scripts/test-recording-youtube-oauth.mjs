import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { before, test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
function load(path, overrides = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = { exports: {} };
  const run = vm.runInThisContext(`(function (module, exports, require) { ${js}\n})`, { filename: path });
  run(loaded, loaded.exports, (key) => overrides[key] ?? require(key));
  return loaded.exports;
}

const oauth = load('../src/lib/recordingYoutubeOAuth.ts');
const origin = 'https://recordings.test';
const key = randomBytes(32);
const clientId = '123-fake.apps.googleusercontent.com';
const clientSecret = 'mock-client-secret';
const cfg = { origin, key, clientId, clientSecret };
const overrides = { '@/lib/recordingYoutubeOAuth': oauth, '@/lib/supabase': { supabase: { auth: { async getUser(token) {
  return token === 'session-a' ? { data: { user: { id: 'a' } }, error: null }
    : token === 'session-b' ? { data: { user: { id: 'b' } }, error: null } : { data: {}, error: new Error('Unauthorized') };
} } } } };
const api = load('../src/app/api/recording-youtube/route.ts', overrides);
const callback = load('../src/app/api/recording-youtube/callback/route.ts', overrides);
const tokenBody = { access_token: 'short-access', refresh_token: 'long-refresh-secret', expires_in: 3599, scope: oauth.youtubeScopes.join(' ') };
const request = (method, { cookie, auth = 'session-a', requestOrigin = origin, body, query = '' } = {}) => new NextRequest(`${origin}/api/recording-youtube${query}`, {
  method, headers: { ...(cookie ? { cookie } : {}), ...(auth ? { authorization: `Bearer ${auth}` } : {}), origin: requestOrigin, 'content-type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
const connection = { userId: 'a', clientId, refreshToken: tokenBody.refresh_token, channelId: 'channel-a', channelTitle: 'wa fun', expiresAt: Date.now() + 60000 };
const rememberedCookie = () => `${oauth.oauthCookieName(cfg, 'connection')}=${oauth.sealRecordingOAuth(connection, key, 'connection')}`;

before(() => { Object.assign(process.env, { RECORDING_YOUTUBE_ORIGIN: origin, RECORDING_YOUTUBE_CLIENT_ID: clientId,
  RECORDING_YOUTUBE_CLIENT_SECRET: clientSecret, RECORDING_YOUTUBE_COOKIE_KEY: key.toString('base64url') }); });

test('state uses PKCE and offline authorization, with no secrets or arbitrary destinations', () => {
  const { url, state } = oauth.startRecordingOAuth(cfg, 'a', true);
  const google = new URL(url);
  assert.equal(google.origin, 'https://accounts.google.com');
  assert.equal(google.searchParams.get('redirect_uri'), `${origin}/api/recording-youtube/callback`);
  assert.equal(google.searchParams.get('access_type'), 'offline');
  assert.equal(google.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(google.searchParams.get('code_challenge'), createHash('sha256').update(state.verifier).digest('base64url'));
  assert.equal(google.searchParams.get('state'), state.state);
  assert.equal(state.returnPath, '/admin?tab=courseRecordings');
  assert.ok(!url.includes(state.verifier) && !url.includes(clientSecret));
});

test('cookie is encrypted, bound to its purpose and key, and expires', () => {
  const sealed = oauth.sealRecordingOAuth(connection, key, 'connection');
  assert.ok(!sealed.includes(connection.refreshToken));
  assert.deepEqual(oauth.openRecordingOAuth(sealed, key, 'connection'), connection);
  assert.equal(oauth.openRecordingOAuth(sealed, key, 'authorize'), null);
  assert.equal(oauth.openRecordingOAuth(sealed, randomBytes(32), 'connection'), null);
  const [iv, tag, blob] = sealed.split('.');
  assert.equal(oauth.openRecordingOAuth(`${iv}.${tag}.${blob[0] === 'x' ? 'y' : 'x'}${blob.slice(1)}`, key, 'connection'), null);
  assert.equal(oauth.openRecordingOAuth(oauth.sealRecordingOAuth({ ...connection, expiresAt: 1 }, key, 'connection'), key, 'connection'), null);
});

test('authorization requires a signed-in operator and a same-origin request', async () => {
  assert.equal((await api.POST(request('POST', { auth: '' }))).status, 401);
  assert.equal((await api.POST(request('POST', { requestOrigin: 'https://other.test' }))).status, 403);
  const authorized = await api.POST(request('POST', { body: { fromAdmin: true, url: 'https://other.test' } }));
  assert.equal(authorized.status, 200);
  const cookie = authorized.headers.get('set-cookie');
  assert.match(cookie, /__Host-recording-yt-authorize=/);
  assert.match(cookie, /HttpOnly/i); assert.match(cookie, /Secure/i); assert.match(cookie, /SameSite=Lax/i);
  const { authorizationUrl } = await authorized.json();
  assert.equal(new URL(authorizationUrl).origin, 'https://accounts.google.com');
});

test('callback rejects invalid state and records only a verified channel and offline permission', async (t) => {
  const { state } = oauth.startRecordingOAuth(cfg, 'a', false);
  const cookie = `${oauth.oauthCookieName(cfg, 'authorize')}=${oauth.sealRecordingOAuth(state, key, 'authorize')}`;
  const send = (nonce) => callback.GET(request('GET', { cookie, query: `/callback?code=test-code&state=${nonce}` }));
  const mock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(init.body.get('code_verifier'), state.verifier);
      assert.equal(init.body.get('client_secret'), clientSecret);
      return Response.json(tokenBody);
    }
    assert.match(url, /^https:\/\/www\.googleapis\.com\/youtube\/v3\/channels\?/);
    return Response.json({ items: [{ id: 'channel-a', snippet: { title: 'wa fun' } }] });
  });
  assert.equal((await send('incorrect-state')).status, 400);
  assert.equal(mock.mock.callCount(), 0);
  const success = await send(state.state);
  assert.equal(success.headers.get('location'), `${origin}/admin/course-recordings?youtube=saved`);
  assert.equal(success.headers.get('referrer-policy'), 'no-referrer');
  const saved = success.cookies.get(oauth.oauthCookieName(cfg, 'connection'));
  assert.ok(saved?.httpOnly && saved?.secure);
  assert.equal(oauth.openRecordingOAuth(saved.value, key, 'connection').userId, 'a');
  assert.equal(mock.mock.callCount(), 2);
});

test('refresh is only for the same operator, never reveals the refresh token, and handles revocation', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(init.body.get('grant_type'), 'refresh_token');
    assert.equal(init.body.get('refresh_token'), connection.refreshToken);
    return Response.json({ access_token: 'short-access', expires_in: 3599 });
  });
  const cookie = rememberedCookie();
  assert.equal((await api.GET(request('GET', { cookie, auth: '' }))).status, 401);
  assert.equal((await (await api.GET(request('GET', { cookie, auth: 'session-b' }))).json()).connection, null);
  assert.equal(mock.mock.callCount(), 0);
  const result = await api.GET(request('GET', { cookie }));
  assert.match(result.headers.get('cache-control'), /no-store/);
  const body = await result.text();
  assert.equal(JSON.parse(body).connection.channelId, 'channel-a');
  assert.equal(JSON.parse(body).connection.accessToken, 'short-access');
  assert.ok(!body.includes(connection.refreshToken));
  mock.mock.mockImplementation(() => Response.json({ error: 'invalid_grant' }, { status: 400 }));
  const revoked = await api.GET(request('GET', { cookie }));
  assert.deepEqual(await revoked.json(), { configured: true, connection: null, expired: true });
  assert.match(revoked.headers.get('set-cookie'), /Max-Age=0/);
});

test('a partial OAuth grant or a missing refresh token cannot be remembered', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ ...tokenBody, scope: oauth.youtubeScopes[0] }));
  await assert.rejects(oauth.requestGoogleRecordingToken(cfg, { code: 'code', verifier: 'key' }), /scopes/);
  mock.mock.mockImplementation(() => Response.json({ ...tokenBody, refresh_token: undefined }));
  await assert.rejects(oauth.requestGoogleRecordingToken(cfg, { code: 'code', verifier: 'key' }), /no_refresh/);
});
