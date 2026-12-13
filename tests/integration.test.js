import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { hash, keyOf, storyText } from '../engine.js';
import { fileUrl } from '../attachments.js';
import { conversationContext } from '../context.js';
import { saveApi, savedKey, resolveApi, endpoint, forgetKey } from '../api.js';
import { quoteBody } from '../chat-view.js';

const who = '阿晏',
    me = '小迟';
const intro = '门外传来脚步声。';
const marker = (text = '开门吗？') => '<!--JJPHONE ' + JSON.stringify({ type: 'msg', from: who, text }) + '-->';
const base = intro + marker();
const message = (text = base, at = 'now') => ({ name: who, mes: text, send_date: at, is_user: false });
const reply = JSON.stringify({ messages: ['等你。'], scene: '' });
function fixture(text = base) {
    const main = [],
        info = [];
    const c = {
        chat: [message(text)],
        chatId: 'door',
        characterId: 0,
        characters: [{ name: who, description: '喜欢喝早茶' }],
        chatMetadata: {},
        name1: me,
        name2: who,
        extensionSettings: {},
        saveMetadataDebounced() {},
        generateQuietPrompt: async (data) => {
            main.push(data);
            return reply;
        },
        saveReply: async (data) => {
            c.chat.push(message(data.getMessage, 'later'));
            p.sync(1, true);
        },
    };
    const p = new Phone(
        () => c,
        (...args) => info.push(args),
    );
    return { p, c, main, info };
}
const phonePhoto = '[图片] 手机自拍，灰色上衣';
const path = 'user/images/阿晏/sdg_170001_abc.png';
const config = {
    mode: 'custom',
    url: 'https://example.test/v1/chat/completions/',
    model: 'cheap',
    noKey: true,
    budget: 2800,
    tokens: 420,
};

test('不弹出残缺标记提示，前面有坏标记也能正常收到后面的来信', () => {
    const { p, c, info } = fixture();
    c.chat.push(
        message(
            '<!--JJPHONE {"broken":' + marker('第一条') + '<!--JJPHONE {"type":"image","desc":"自拍",}-->',
            'later',
        ),
    );
    p.sync(1, true);
    assert.equal(info.filter((x) => x[0] === 'tip').length, 0);
    assert.equal(info.filter((x) => x[0] === 'incoming').length, 2);
    assert.equal(p.history(who).at(-1).format, 'photo');
    assert.equal(p.history(who).at(-2).text, '第一条');
});
test('引用待发和确认之间画室插入、重写标签，收到回复后重载，引用仍能定位', async () => {
    const { p, c, main } = fixture();
    const original = p.history(who)[0];
    p.draft(who).quote = original.id;
    p.stage(who, '再想想');
    p.stage(who, '…');
    c.chat[0].mes += '\n\nimage###旧图###';
    p.sync();
    const generating = p.send(who);
    c.chat[0].mes = base + '\n\n<draw>改图</draw>';
    p.sync();
    await generating;
    assert.equal(main.length, 1);
    assert.match(main[0].quietPrompt, /引用阿晏「开门吗？」/);
    p.attach();
    const [before, after] = p.history(who);
    assert.equal(before.id, original.id);
    assert.equal(after.quote, original.id);
    assert.match(quoteBody(p, after.quote), /data-act="jump".*开门吗/);
    assert.match(after.quotedText, /开门吗/);
    c.chat[0].mes = base.replace('开门吗', '明天见');
    p.sync();
    assert.deepEqual(
        p.history(who).map((x) => x.text),
        ['明天见？'],
    );
});
test('迁移 0.2 的生图前后两个楼层标识，已读与收藏都保留', () => {
    const { p, c } = fixture(base + '\n\nimage###画室新图###');
    const m = c.chat[0],
        raw = hash(JSON.stringify([m.name, m.is_user, m.send_date, m.mes])),
        id = keyOf(m) + '-0';
    c.chatMetadata.jijiIPhone = {
        v: 1,
        on: true,
        contacts: [],
        drafts: [],
        stars: [raw + '-0'],
        read: [raw + '-0'],
        turns: [
            {
                owner: me,
                at: raw,
                base: raw,
                items: [{ kind: 'msg', id: 'response', from: me, to: who, owner: me, text: '好', quote: id }],
            },
        ],
    };
    p.attach();
    assert.equal(p.history(who).length, 2);
    assert.equal(p.unbox().length, 0);
    assert.deepEqual(p.db.stars, [id]);
    assert.match(p.history(who)[1].quotedText, /开门吗/);
    c.chat[0].mes = base;
    p.sync();
    assert.equal(p.history(who).length, 2);
    assert.equal(storyText({ mes: base + '\nX-[style]', extra: { sdg_tag: 'X-[style]' } }), base);
});
test('自定义地址与密钥分离，切换地址不带旧钥，记住与清除均生效', (t) => {
    const { c, p } = fixture();
    const memory = new Map();
    const old = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', {
        configurable: true,
        value: {
            getItem: (k) => memory.get(k),
            setItem: (k, v) => memory.set(k, v),
            removeItem: (k) => memory.delete(k),
        },
    });
    t.after(() => {
        if (old) Object.defineProperty(globalThis, 'sessionStorage', old);
        else delete globalThis.sessionStorage;
    });
    saveApi(p, { ...config, key: 'test-secret', noKey: false });
    assert.equal(savedKey(p.prefs.api), 'test-secret');
    assert.equal(savedKey({ ...p.prefs.api, url: 'https://other.example/v1' }), '');
    assert.equal(p.prefs.api.url, 'https://example.test/v1');
    assert.doesNotMatch(JSON.stringify([c.extensionSettings, c.chatMetadata]), /test-secret/);
    assert.throws(() => endpoint('https://example.test/v1?key=abc'));
    assert.throws(() => endpoint('javascript:bad'));
    forgetKey(p.prefs.api);
    assert.throws(() => resolveApi(c, p.prefs.api), /密钥/);
});
test('独立 API 即使主模型断开也能发，含角色与近期剧情，私聊互相隔离，正文能接上', async (t) => {
    const { p, c, main } = fixture(
        '<think>不要带走</think>' +
            base +
            marker('路人专属测试私信').replace(who, '路人') +
            '\n\nimage###画室敏感提示###',
    );
    c.onlineStatus = 'no_connection';
    c.getRequestHeaders = () => ({});
    c.getCharacterCardFields = () => ({ description: '喜欢喝早茶', persona: '喜欢早起' });
    saveApi(p, config);
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, opt) => {
        requests.push({ url, body: JSON.parse(opt.body) });
        return Response.json({
            choices: [{ message: { content: JSON.stringify({ messages: ['好呀'], scene: '他等在门口。' }) } }],
        });
    });
    p.stage(who, '来啦');
    p.stage(who, '等等');
    assert.equal(requests.length, 0);
    await p.send(who);
    assert.equal(main.length, 0);
    assert.equal(requests.length, 1);
    const { body } = requests[0];
    assert.equal(body.custom_url, 'https://example.test/v1');
    assert.equal(body.max_tokens, 420);
    assert.equal(body.model, 'cheap');
    const txt = body.messages.map((x) => x.content).join('\n');
    for (const part of ['喜欢喝早茶', '喜欢早起', '开门吗', '脚步声', '来啦', '等等'])
        assert.ok(txt.includes(part));
    assert.doesNotMatch(txt, /路人专属测试私信|不要带走|画室敏感提示|JJPHONE/);
    assert.equal(c.chat.at(-1).mes, '他等在门口。');
    const story = structuredClone(c.chat);
    p.intercept(story, 16000, 'normal');
    assert.match(story[0].mes, /来啦[\s\S]*好呀/);
    assert.equal(requests.length, 1);
});
test('切换来源后，草稿中的旧引用不会自动带进新分支', async () => {
    const { p, c, main } = fixture();
    p.draft(who).quote = p.history(who)[0].id;
    p.stage(who, '我知道了');
    c.chat[0].mes = intro + marker('另一条分支');
    await p.send(who);
    assert.equal(main.length, 0);
    assert.equal(p.draft(who).queue.length, 1);
    c.chat[0].mes = base;
    await p.send(who);
    assert.equal(main.length, 1);
});
test('独立 API 失败不切回酒馆主模型，不清空已确认的草稿', async (t) => {
    const { p, c, main, info } = fixture();
    saveApi(p, config);
    c.getRequestHeaders = () => ({});
    t.mock.method(globalThis, 'fetch', async () => new Response('bad', { status: 429 }));
    p.stage(who, '等我');
    await p.send(who);
    assert.ok(info.some((x) => x[0] === 'tip' && x[1].includes('429')));
    assert.equal(main.length, 0);
    assert.deepEqual(p.draft(who).queue, ['等我']);
    assert.equal(p.history(who).length, 1);
});
test('连接档案不加载主预设也不切换主连接，换聊天会中止请求', async () => {
    const { p, c, main } = fixture();
    c.extensionSettings.connectionManager = {
        profiles: [{ mode: 'cc', api: 'custom', model: 'small', id: 'profile' }],
    };
    let signal, finish;
    c.ConnectionManagerRequestService = {
        sendRequest(id, items, tokens, opts, extra) {
            assert.equal(id, 'profile');
            assert.equal(opts.includePreset, false);
            assert.equal(extra.model, 'other');
            signal = opts.signal;
            return new Promise((resolve) => {
                finish = resolve;
            });
        },
    };
    saveApi(p, { mode: 'profile', profile: 'profile', override: 'other' });
    p.stage(who, '确认');
    const job = p.send(who);
    c.chatId = 'different';
    c.chatMetadata = {};
    p.attach();
    assert.ok(signal.aborted);
    finish({ content: reply });
    await job;
    assert.equal(main.length, 0);
    assert.equal(p.history(who).length, 1);
});
test('只为新照片自动生图，串行去重并缓存，重画不改正文，切换存档丢弃迟到结果', async (t) => {
    const { p, c } = fixture(intro + marker(phonePhoto));
    const requests = [];
    globalThis.__sdgDebug = {
        generateImage: async (desc) => {
            requests.push(desc);
            return { image: path };
        },
    };
    t.after(() => delete globalThis.__sdgDebug);
    p.prefs.autoDraw = true;
    p.prefs.auto = false;
    c.chat.push(message(marker(phonePhoto + '和门铃'), 'later'));
    p.sync(1, true);
    p.sync(1, true);
    const id = p.history(who)[1].id;
    await p.studio.draw(id);
    assert.equal(requests.length, 1);
    assert.equal(c.chat.length, 2);
    p.attach();
    assert.ok(p.history(who)[1].media.includes('/sdg_'));
    assert.equal(p.history(who)[0].media, undefined);
    const prev = c.chat[1].mes;
    await p.studio.draw(id);
    assert.equal(c.chat[1].mes, prev);
    assert.equal(requests.length, 2);
    let done;
    globalThis.__sdgDebug.generateImage = () => new Promise((r) => (done = r));
    const task = p.studio.draw(id);
    await Promise.resolve();
    c.chatId = 'second';
    c.chatMetadata = {};
    p.attach();
    done({ image: path });
    await task;
    assert.deepEqual(p.db.drawn, []);
});
test('画室只接收合法本地图片，默认不自发请求，长正文完整保留', async (t) => {
    const { c, p } = fixture();
    globalThis.__sdgDebug = {
        generateImage: async () => {
            throw Error('unexpected');
        },
    };
    t.after(() => delete globalThis.__sdgDebug);
    c.chat.push(message('甲'.repeat(5000) + marker(phonePhoto), 'later'));
    p.sync(1, true);
    assert.equal(p.studio.jobs.size, 0);
    assert.ok(conversationContext(p, who).includes('甲'.repeat(5000)));
    for (const src of [
        'https://test.com/user/images/sdg_12_ab.png',
        '/user/images/../sdg_12_ab.png',
        '/user/images/%2e%2e/sdg_12_ab.png',
        '/user/images/user/avatar.png',
    ])
        assert.equal(fileUrl(src), '');
    assert.equal(fileUrl(path), '/user/images/' + encodeURIComponent(who) + '/sdg_170001_abc.png');
});
