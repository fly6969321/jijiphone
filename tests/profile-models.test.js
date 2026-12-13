import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listModels, requestReply, resolveApi, saveApi } from '../api.js';

function host(t) {
    const main = {
        id: 'main',
        api: 'custom',
        model: 'full',
        'api-url': 'https://main.example/v1',
        'secret-id': 'a',
    };
    const phone = { id: 'phone', api: 'custom', 'api-url': 'https://chat.example/v1', 'secret-id': 'b' };
    const c = {
        extensionSettings: { connectionManager: { profiles: [main, phone], selectedProfile: 'main' } },
        CONNECT_API_MAP: {
            custom: { selected: 'openai', source: 'custom' },
            google: { selected: 'openai', source: 'makersuite' },
            claude: { selected: 'openai', source: 'claude' },
        },
        getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
        ConnectionManagerRequestService: { sendRequest: t.mock.fn(async () => ({ content: 'OK' })) },
    };
    const raw = { mode: 'profile', profile: phone.id };
    return { c, main, phone, raw, send: c.ConnectionManagerRequestService.sendRequest };
}

test('拉取使用指定档案的地址和密钥 ID，未设默认模型也能拉取，不发消息', async (t) => {
    const { c, raw, send } = host(t);
    const before = structuredClone(c.extensionSettings);
    const signal = new AbortController().signal;
    const fetcher = t.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(url, '/api/backends/chat-completions/status');
        assert.equal(init.signal, signal);
        assert.deepEqual(JSON.parse(init.body), {
            chat_completion_source: 'custom',
            secret_id: 'b',
            custom_url: 'https://chat.example/v1',
        });
        return Response.json({ data: [{ id: 'swift' }, 'mini', { name: 'mini' }, null, {}, '  '] });
    });
    assert.deepEqual(await listModels(c, { ...raw, key: 'unrelated', url: 'https://ignored.example' }, signal), [
        'mini',
        'swift',
    ]);
    assert.equal(fetcher.mock.callCount(), 1);
    assert.equal(send.mock.callCount(), 0);
    assert.deepEqual(c.extensionSettings, before);
});

test('测试和微信回复都用选中模型，恢复跟随档案时不再覆盖，不改动正文', async (t) => {
    const { c, phone, raw, send } = host(t);
    phone.model = 'default';
    const before = structuredClone(c.extensionSettings);
    const p = {
        prefs: {},
        ctx: () => c,
        setup(value) {
            Object.assign(this.prefs, value);
        },
    };
    const run = (test) => requestReply(c, p.prefs.api, '', '你好', null, new AbortController(), test);
    saveApi(p, { ...raw, override: 'mini' });
    await run(true);
    await run(false);
    saveApi(p, { ...raw, override: '' });
    await run(false);
    assert.deepEqual(
        send.mock.calls.map(({ arguments: [id, , tokens, , override] }) => [id, tokens, override]),
        [
            ['phone', 32, { model: 'mini' }],
            ['phone', undefined, { model: 'mini' }],
            ['phone', undefined, {}],
        ],
    );
    assert.deepEqual(c.extensionSettings, before);
});

test('换档案时使用对应接口，重新拉取能看到更新的模型', async (t) => {
    const { c, main, phone, raw } = host(t);
    phone.api = 'google';
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (_, init) => {
        const { chat_completion_source, secret_id, custom_url } = JSON.parse(init.body);
        calls.push([chat_completion_source, secret_id, custom_url]);
        return Response.json({ models: [{ value: 'v' + calls.length }] });
    });
    assert.deepEqual(await listModels(c, raw), ['v1']);
    assert.deepEqual(await listModels(c, { ...raw, profile: main.id }), ['v2']);
    assert.deepEqual(await listModels(c, raw), ['v3']);
    assert.deepEqual(calls, [
        ['makersuite', 'b', undefined],
        ['custom', 'a', main['api-url']],
        ['makersuite', 'b', undefined],
    ]);
});

test('酒馆使用内置列表的接口只从对应模型菜单读取', async (t) => {
    const { c, phone, raw } = host(t);
    phone.api = 'claude';
    const fetcher = t.mock.method(globalThis, 'fetch', async () => assert.fail('不应联网'));
    t.after(() => {
        delete globalThis.document;
    });
    globalThis.document = {
        getElementById(id) {
            assert.equal(id, 'model_claude_select');
            return { options: [{ value: '' }, { value: 'available' }, { value: 'other', disabled: true }] };
        },
    };
    assert.deepEqual(await listModels(c, raw), ['available']);
    assert.equal(fetcher.mock.callCount(), 0);
});

test('档案失效或拉取失败时，不回退到主模型或其他档案', async (t) => {
    const { c, raw, phone, send } = host(t);
    const fetcher = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 403 }));
    await assert.rejects(listModels(c, raw), /403/);
    await assert.rejects(listModels(c, { ...raw, profile: 'gone' }), /有效/);
    delete phone['api-url'];
    await assert.rejects(listModels(c, raw), /地址/);
    assert.throws(() => resolveApi(c, raw), /模型/);
    assert.equal(fetcher.mock.callCount(), 1);
    assert.equal(send.mock.callCount(), 0);
});
