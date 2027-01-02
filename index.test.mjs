import { runInNewContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import plugin from './index.mjs';

const spec = plugin({ webProvider: options => options });

test('保留 Supabase 会话', async () => {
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

test('清单声明的默认配置与执行行为一致', () => {
  const manifest = JSON.parse(readFileSync(new URL('./prism-plugin.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.fromEntries(manifest.configSchema.map(field => [field.key, field.default])), { defaultInstrumental: false });
});

test('不依赖宿主私有环境变量，缺省使用内置地址', async () => {
  const source = readFileSync(new URL('./index.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /process\.env\.FLOWMUSIC_/);
  assert.match(source, /https:\/\/www\.flowmusic\.app/);
  assert.match(source, /https:\/\/sb\.flowmusic\.app/);
});

test('配置读取优先 ctx.config.get，并兼容旧 store', async () => {
  const provider = plugin({ webProvider: options => options, buildCookieHeader: () => '' });
  let prompt;
  await provider.execute({
    config: { get: () => ({ defaultInstrumental: true }) },
    store: { read: () => ({ defaultInstrumental: false }) },
    webFetch: async (_pid, _url, options) => {
      prompt = JSON.parse(options.body).parts[0].content;
      return { status: 400, ok: false, text: () => '{}' };
    },
  }, { body: { prompt: 'gentle piano', lyrics: 'mock lyrics' },
    account: { profileId: 'test', session: { access_token: 'mock' } } });
  assert.equal(prompt.includes('instrumental music only, without vocals'), true);
});

test('纯音乐配置实际写入生成提示词，显式 false 保留歌词', async () => {
  const provider = plugin({ webProvider: options => options, buildCookieHeader: () => '' });
  for (const [cfg, instrumental, expected] of [
    [undefined, undefined, false], [{ defaultInstrumental: true }, undefined, true],
    [{ defaultInstrumental: true }, false, false], [{ defaultInstrumental: false }, true, true],
  ]) {
    let prompt;
    await provider.execute({
      store: { read: key => {
        assert.ok(['plugin-config/flowmusic', 'ext-config/flowmusic'].includes(key));
        return key === 'plugin-config/flowmusic' ? cfg : undefined;
      } },
      webFetch: async (_pid, _url, options) => {
        prompt = JSON.parse(options.body).parts[0].content;
        return { status: 400, ok: false, text: () => '{}' };
      },
    }, { body: { prompt: 'gentle piano', lyrics: 'mock lyrics', instrumental },
      account: { profileId: 'test', session: { access_token: 'mock' } } });
    assert.equal(prompt.includes('instrumental music only, without vocals'), expected);
    assert.equal(prompt.includes('mock lyrics'), !expected);
  }
});

test('页面身份回调可独立运行，仅返回同源且唯一的账号', () => {
  const { pageIdentity } = plugin({ webProvider: options => options });
  assert.equal(typeof pageIdentity, 'function');
  const origin = 'https://example.invalid';
  const page = {
    location: { origin },
    window: { WIZ_global_data: { oPEP7c: 'Alice@example.invalid' } },
    document: { querySelectorAll: () => [] }
  };
  const identify = runInNewContext('(' + pageIdentity.toString() + ')', page);
  assert.equal(identify('https://other.invalid', true), null);
  assert.equal(identify(origin, () => null, false), 'al•••ce@example.invalid');
  assert.equal(identify(origin, () => null, true), 'alice@example.invalid');
  assert.equal(identify(origin, false), 'al•••ce@example.invalid');
  assert.equal(identify(origin, true), 'alice@example.invalid');
  page.document.querySelectorAll = () => [{
    getClientRects: () => [{}], closest: () => null,
    getAttribute: () => 'other@example.invalid'
  }];
  assert.equal(identify(origin, true), null);
});
