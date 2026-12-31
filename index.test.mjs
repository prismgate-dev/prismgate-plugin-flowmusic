import test from 'node:test';
import assert from 'node:assert/strict';
import plugin from './index.mjs';

const spec = plugin({ webProvider: options => options });

test('启用 SDK 脱敏身份读取，保留 Supabase 会话', async () => {
  assert.equal(spec.googleIdentity, true);
  const data = { access_token: 'mock', user: { email: 'test@example.invalid' } };
  const cookies = [{ name: 'sb-mock-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(data)).toString('base64url') }];
  const { session } = await spec.extractSession({}, { cookies });
  assert.equal(session.access_token, 'mock');
});
