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

function assertRateLimited(result) {
  assert.deepEqual(result, {
    status: 429, retryable: true, cooldownScope: 'model', retryAfterMs: 180000,
    body: { code: 'RATE_LIMITED', retryable: true, error: 'Flow Music 当前账号触发频率或配额限制，将自动切换其他可用账号' },
  });
}

test('仅对未受理的音乐提交返回模型限流信号', async () => {
  const provider = plugin({ webProvider: options => options, buildCookieHeader: () => '' });
  const execute = (status, data, extra) => provider.execute({
    webFetch: async () => ({ status, ok: status === 200, text: () => JSON.stringify(data), json: () => data }),
  }, { account: { profileId: 'test', session: { access_token: 'mock' } }, body: { prompt: 'test' }, ...extra });
  assertRateLimited(await execute(429, {}));
  assertRateLimited(await execute(403, { error: 'QUOTA_EXCEEDED' }));
  assertRateLimited(await execute(200, { error: { code: 'RATE_LIMIT' } }));
  assert.ok(!(await execute(429, { error: 'insufficient_quota' })).retryable);
  assert.ok(!(await execute(429, { job_id: 'job' })).retryable);
  assert.ok(!(await execute(429, {}, { task: true, remote: 'job' })).retryable);
});
