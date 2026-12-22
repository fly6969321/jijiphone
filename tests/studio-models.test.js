import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { drawPhoto, fetchStudioModels, savedModels, studioSites, studioStyles } from '../studio-bridge.js';
import { siteLabel } from '../studio-settings.js';

const src = 'data:image/png;base64,AAAA';
const image = '/user/images/sdg_1000_phone.png';
const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
const rendered = () => json({ data: [{ b64_json: 'AAAA' }] });
function fixture(t) {
    const sites = [
        {
            id: 'main',
            name: '正文',
            endpoint: 'https://main.test/v1',
            key: 'main-private',
            model: 'main-img',
            active: true,
        },
        {
            id: 'photos',
            name: '照片',
            endpoint: 'https://phone.test/v1/images/generations',
            key: 'phone-private',
            model: 'current',
            models: ['first', 'first'],
            size: '1024x1536',
            quality: 'high',
        },
        {
            id: 'posts',
            name: '动态',
            endpoint: 'https://social.test/v1/chat/completions',
            model: 'art',
            key: 'social-private',
        },
    ];
    const styles = [
        { id: 'text', name: '正文', value: '正文正文 {Description}' },
        {
            id: 'film',
            name: '胶片',
            value: '<pic>胶片 {Description} {Common}</pic>',
            common: '柔光',
            group: '人像',
        },
        { id: 'paint', name: '水彩', value: '水彩 {Description}', common: '浅色' },
    ];
    const calls = [],
        native = [];
    const ctx = {
        chatId: 'a',
        name1: '云',
        name2: '青',
        chatMetadata: {},
        extensionSettings: {},
        getRequestHeaders: () => ({ 'X-CSRF-Token': 'tavern-local', Authorization: 'not-for-sites' }),
        chat: [
            {
                name: '青',
                mes: '<!--JJPHONE [{"type":"photo","from":"青","text":"窗边小猫"},{"type":"xhs","from":"小黎","text":"傍晚","image":"晚霞"}]-->',
            },
        ],
    };
    globalThis.jijiDrawgen = {
        listSites: () => sites,
        draw: async (desc, id) => {
            native.push([desc, id]);
            return { image };
        },
    };
    globalThis.__sdgDebug = {
        getProfiles: (kind) => (kind === 'gen' ? structuredClone(sites) : []),
        getPresets: () => styles,
        activePreset: () => styles[0],
        styleGroupOf: (s) => s.group,
        styleCommonText: (s) => s.common,
        applyCommonPlaceholder: (raw, common) => raw.replace('{Common}', common),
        buildStyleCore: (tpl, desc) => tpl.replace('{Description}', desc),
        buildFinalPrompt: (desc) => '正文 ' + desc,
        genImageUnified: async (prompt, id) => {
            native.push([prompt, id]);
            return { image: src };
        },
        normalizeGenSize: (size, fixed) => (fixed ? '1*1' : size || '1024x1024'),
        imgUrlFromGen: (data) => (data?.data?.[0]?.b64_json ? src : ''),
        imgUrlFromChat: (data) => data?.choices?.[0]?.message?.content,
        normalizeImageToDataUrl: async (url) => {
            assert.equal(url, src);
            return src;
        },
        persistGenImage: async (url) => {
            assert.equal(url, src);
            return image;
        },
    };
    const mock = t.mock.method(globalThis, 'fetch', async (url, o) => {
        calls.push({ url, body: o.body && JSON.parse(o.body), headers: o.headers, method: o.method });
        return rendered();
    });
    t.after(() => {
        delete globalThis.__sdgDebug;
        delete globalThis.jijiDrawgen;
    });
    return { ctx, sites, styles, calls, native, mock };
}

test('只展示站点和画风名称，按指定站点拉模型，适配完整生图路径和不同列表结构', async (t) => {
    const { ctx, sites, mock } = fixture(t);
    assert.doesNotMatch(JSON.stringify([studioSites(), studioStyles()]), /private|\.test|Description|柔光/);
    assert.equal(studioStyles()[1].group, '人像');
    assert.deepEqual(savedModels('photos'), ['current', 'first']);
    const before = structuredClone(sites);
    mock.mock.mockImplementation(async (url, opts) => {
        assert.equal(url, 'https://phone.test/v1/models');
        assert.equal(opts.method, 'GET');
        assert.deepEqual(opts.headers, { Accept: 'application/json', Authorization: 'Bearer phone-private' });
        return json({
            data: [{ id: ' a ' }, { name: 'b' }, { model: 'c' }, 'a', null, {}, '', 'phone-private'],
        });
    });
    assert.deepEqual(await fetchStudioModels(ctx, 'photos'), ['a', 'b', 'c']);
    assert.deepEqual(sites, before);
    assert.deepEqual(ctx.extensionSettings, {});
});

test('站点失效或拉取中途换了配置会丢弃旧结果，不泄露报错内容', async (t) => {
    const { ctx, sites, mock } = fixture(t);
    await assert.rejects(fetchStudioModels(ctx, 'removed'), /站点不可用/);
    assert.equal(mock.mock.callCount(), 0);
    mock.mock.mockImplementation(async () => json({ error: 'sensitive detail' }, 401));
    await assert.rejects(
        fetchStudioModels(ctx, 'photos'),
        (e) => e.message.includes('401') && !e.message.includes('sensitive'),
    );
    mock.mock.mockImplementation(async () => json({ data: [] }));
    await assert.rejects(fetchStudioModels(ctx, 'photos'), /手动填写/);
    mock.mock.mockImplementation(async () => {
        sites[1].endpoint = 'https://new.test/v1';
        return json(['old-model']);
    });
    await assert.rejects(fetchStudioModels(ctx, 'photos'), /重新拉取/);
});

test('微信和应用各自使用入队时的模型和画风，保留各自的公共块，不改正文和手机密钥', async (t) => {
    const { ctx, sites, styles, calls, native } = fixture(t);
    const p = new Phone(() => ctx);
    p.setup({
        photoSite: 'photos',
        photoModel: 'custom',
        photoStyle: 'film',
        socialSite: 'posts',
        socialModel: 'custom2',
        socialStyle: 'paint',
        socialDraw: true,
        onlinePhotos: false,
    });
    assert.equal(siteLabel(p), '分别设置');
    const before = structuredClone([sites, styles]);
    const photo = p.history('青')[0],
        note = p.world.catalog('xhs')[0];
    const jobs = [p.studio.draw(photo.id), p.studio.draw(note.id, true)];
    p.setup({ photoModel: 'changed', socialStyle: 'film', socialModel: 'different' });
    assert.deepEqual(await Promise.all(jobs), [image, image]);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://phone.test/v1/images/generations');
    assert.deepEqual(calls[0].body, {
        model: 'custom',
        prompt: '胶片 窗边小猫 柔光',
        size: '1024x1536',
        quality: 'high',
        response_format: 'b64_json',
        n: 1,
    });
    assert.equal(calls[1].url, 'https://social.test/v1/chat/completions');
    assert.equal(calls[1].body.model, 'custom2');
    assert.equal(calls[1].body.messages[0].content[0].text, '水彩 晚霞\n\n浅色');
    assert.equal(calls[1].headers.Authorization, 'Bearer social-private');
    assert.deepEqual([sites, styles], before);
    assert.deepEqual(native, []);
    assert.doesNotMatch(JSON.stringify([p.prefs, p.db]), /private|\.test|Description/);
});

test('只选画风沿用画室的生图通道，模型相同或跟随时继续走原接口', async (t) => {
    const { ctx, calls, native } = fixture(t);
    await drawPhoto(ctx, '猫', { site: 'photos', style: 'film' });
    await drawPhoto(ctx, '猫', { style: 'paint' });
    await drawPhoto(ctx, '猫', { site: 'photos', model: 'current' });
    await drawPhoto(ctx, '猫', {});
    assert.deepEqual(native, [
        ['胶片 猫 柔光', 'photos'],
        ['水彩 猫\n\n浅色', undefined],
        ['猫', 'photos'],
        ['猫', undefined],
    ]);
    assert.equal(calls.length, 0);
});

test('画风删除、模型未绑定站点、画室降级时禁止误用正文配置', async (t) => {
    const { ctx, calls, native } = fixture(t);
    await assert.rejects(drawPhoto(ctx, '猫', { site: 'photos', model: 'custom', style: 'deleted' }), /画风/);
    await assert.rejects(drawPhoto(ctx, '猫', { model: 'custom' }), /指定生图站/);
    delete globalThis.__sdgDebug;
    await assert.rejects(drawPhoto(ctx, '猫', { site: 'posts', model: 'custom' }), /画室/);
    assert.deepEqual([calls, native], [[], []]);
});

test('手填模型失败时保留原图，不重复提交或降级到正文模型', async (t) => {
    const { ctx, mock, native } = fixture(t);
    const p = new Phone(() => ctx);
    const photo = p.history('青')[0];
    assert.equal(await p.studio.draw(photo.id), image);
    p.setup({ photoSite: 'photos', photoModel: 'missing' });
    mock.mock.mockImplementation(async () => json({ error: 'private' }, 400));
    await p.studio.draw(photo.id);
    assert.equal(mock.mock.callCount(), 1);
    assert.equal(native.length, 1);
    assert.equal(p.history('青')[0].media, image);
});

test('代理拉模型与代理 chat 使用同一站点，独立模型沿用当前画风，支持流式结果', async (t) => {
    const { ctx, sites, mock } = fixture(t);
    sites[2].proxy = true;
    mock.mock.mockImplementation(async (url, req) => {
        const body = JSON.parse(req.body);
        assert.equal(body.custom_url, 'https://social.test/v1');
        assert.equal(body.custom_include_headers, 'Authorization: "Bearer social-private"');
        assert.equal(body.secret_id, 'jjphone-independent');
        if (url.endsWith('/status')) return json({ data: [{ model: 'another' }] });
        assert.equal(url, '/api/backends/chat-completions/generate');
        assert.equal(body.model, 'another');
        assert.equal(body.messages[0].content[0].text, '正文 黄昏');
        return new Response(
            'data: ' + JSON.stringify({ choices: [{ delta: { content: src } }] }) + '\n\ndata: [DONE]\n',
        );
    });
    assert.deepEqual(await fetchStudioModels(ctx, 'posts'), ['another']);
    assert.equal((await drawPhoto(ctx, '黄昏', { site: 'posts', model: 'another' })).image, image);
    assert.equal(mock.mock.callCount(), 2);
});

test('公益站异步生图仅提交一次，后续在同一代理站点查任务', async (t) => {
    const { ctx, sites, mock } = fixture(t);
    Object.assign(sites[1], { endpoint: 'https://demo.yeelo.fun/v1', proxy: true });
    const methods = [];
    mock.mock.mockImplementation(async (url, req) => {
        methods.push(req.method);
        assert.equal(req.headers.Authorization, 'Bearer phone-private');
        assert.equal(req.headers['X-CSRF-Token'], 'tavern-local');
        if (req.method === 'POST') {
            assert.equal(JSON.parse(req.body).async, true);
            return json({ data: { task_id: 'task-a' } });
        }
        assert.equal(url, '/proxy/' + encodeURIComponent('https://demo.yeelo.fun/v1/images/tasks/task-a'));
        return json({ result: { image_base64: 'AAAA' } });
    });
    assert.equal((await drawPhoto(ctx, '猫', { site: 'photos', model: 'gpt-image-2.6' })).image, image);
    assert.deepEqual(methods, ['POST', 'GET']);
});

test('虾蹬用画室支持的固定模型列表，不向无列表的站点发送查询', async (t) => {
    const { ctx, sites, calls } = fixture(t);
    sites[1].endpoint = 'https://ai01.teleapi.top/draw-api/v1';
    assert.deepEqual(await fetchStudioModels(ctx, 'photos'), ['xiadeng-image-1', 'agnes-image-2.5-flash']);
    await assert.rejects(drawPhoto(ctx, '猫', { site: 'photos', model: 'wrong' }), /不支持/);
    await drawPhoto(ctx, '猫', { site: 'photos', model: 'xiadeng-image-1' });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, { size: '1*1', prompt: '正文 猫' });
});

test('关闭手机再打开，原来排队的图片不发请求，已经在途的旧图不写回', async t => {
    const { ctx } = fixture(t);
    const p = new Phone(() => ctx);
    let finish;
    const calls = [];
    globalThis.jijiDrawgen.draw = async desc => {
        calls.push(desc);
        if (calls.length === 1) await new Promise(resolve => { finish = resolve; });
        return { image };
    };
    const first = p.studio.draw(p.history('青')[0].id);
    const queued = p.studio.draw(p.world.catalog('xhs')[0].id);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 1);
    p.enable(false);
    p.enable(true);
    finish();
    await Promise.all([first, queued]);
    assert.equal(calls.length, 1);
    assert.deepEqual(p.db.drawn, []);
    assert.equal(await p.studio.draw(p.history('青')[0].id), image);
});

test('切卡后新图无需等待旧卡挂起的请求，旧回包不能覆盖新图', async t => {
    const { ctx } = fixture(t);
    const p = new Phone(() => ctx);
    let release, count = 0;
    globalThis.jijiDrawgen.draw = async () => {
        if (++count === 1) { await new Promise(resolve => { release = resolve; }); return {image:'/user/images/old.png'}; }
        return { image };
    };
    const old = p.studio.draw(p.history('青')[0].id);
    await new Promise(resolve => setImmediate(resolve));
    ctx.chatId = 'b'; ctx.chatMetadata = {}; p.attach();
    const fresh = p.studio.draw(p.history('青')[0].id);
    await new Promise(resolve => setImmediate(resolve));
    try { assert.equal(count, 2); } finally { release(); await Promise.all([old, fresh]); }
    assert.deepEqual(p.db.drawn.map(d=>d.url), [image]);
});

test('图片任务成功和失败后均刷新一次，刷新时已清除生成中状态', async t => {
    const { ctx } = fixture(t);
    const busy = [];
    const p = new Phone(() => ctx, (event, id) => {
        if (event === 'studio') busy.push(p.studio.jobs.has(id));
    });
    const id = p.history('青')[0].id;
    await p.studio.draw(id);
    globalThis.jijiDrawgen.draw = async () => { throw Error('offline'); };
    await p.studio.draw(id);
    assert.equal(p.studio.errors.has(id), true);
    assert.deepEqual(busy, [true, false, true, false]);
});
