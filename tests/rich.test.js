import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { card, decode, packet, money, preview, applyAction } from '../messages.js';
import { fileUrl, visionInput } from '../attachments.js';
import { avatar } from '../art.js';
import { cardHtml } from '../chat-view.js';

const image = '/user/files/jjphone-test001.jpg';
const sound = '/user/files/jjphone-test002.webm';
const user = '小迟',
    name = '阿晏';
const transfer = '[转账] ¥520.00 请收款（给宝宝的开门买路财）';
function setup(messages = ['收到'], text = transfer) {
    const calls = [];
    const c = {
        name1: user,
        name2: name,
        chatId: 'first',
        chatMetadata: {},
        extensionSettings: {},
        chat: [
            {
                name,
                is_user: false,
                mes: '门口。<!--JJPHONE ' + JSON.stringify({ type: 'msg', from: name, text }) + '-->',
                send_date: 'now',
            },
        ],
        getThumbnailUrl: (type, file) => '/thumbnail?type=' + type + '&file=' + file,
        generateQuietPrompt: async (input) => {
            calls.push(input);
            return JSON.stringify({ messages, scene: '' });
        },
    };
    const p = new Phone(() => c);
    const history = () => p.history(name);
    const story = () => {
        const tmp = structuredClone(c.chat);
        p.intercept(tmp, 8000, 'normal');
        return tmp[0].mes;
    };
    return { c, p, calls, history, story };
}
test('识别旧版转账、微信红包，金额精确到分，不把普通文字识别成付款', () => {
    assert.deepEqual(decode(transfer), packet('transfer', 52000, '给宝宝的开门买路财'));
    assert.equal(decode('[微信转账] ￥52,000.00 请收款（押金）').cents, 5200000);
    assert.equal(decode('【红包】0.01元 恭喜').cents, 1);
    assert.equal(money('1314.1'), 131410);
    for (const n of ['0', '-1', 'NaN', '1e5', '0.001', '999999999', '+99', '1.2.3']) {
        assert.equal(money(n), 0);
        assert.equal(decode('[转账] ' + n).format, undefined);
    }
    assert.equal(decode('想给你转账 520 元').format, undefined);
});
test('收款与退回互斥，仅允许当前对方，重抽再切回可恢复', () => {
    const { p, c, history, story, calls } = setup([], '[红包] ¥66.66（新年快乐）');
    const [red] = history();
    assert.doesNotMatch(preview(red, user), /66.66/);
    assert.equal(p.change('好友', red.id, 'refund'), false);
    assert.equal(p.change(name, red.id, 'accept'), true);
    assert.equal(p.change(name, red.id, 'refund'), false);
    assert.equal(p.change(name, red.id, 'accept'), false);
    assert.match(story(), /已领取/);
    assert.equal(calls.length, 0);
    const original = c.chat[0].mes;
    c.chat[0].mes = '他走远了';
    p.sync();
    assert.equal(history().length, 0);
    assert.doesNotMatch(story(), /红包|已领取/);
    c.chat[0].mes = original;
    p.attach();
    assert.equal(history()[0].receipt, 'accept');
});
test('批量混发只请求一次，引用和转账序号一致，模型不能重复领取或代替玩家收款', async () => {
    const { p, calls, history, story } = setup([
        '[领取] 2',
        '[退回] 2',
        '[领取] 1',
        '[退回] 3',
        '[表情包] 贴贴',
        '[语音 3秒] 谢谢你',
    ]);
    const d = p.draft(name);
    d.quote = history()[0].id;
    p.stage(name, '还给你');
    p.stage(name, packet('red', 1688, '好运'));
    p.stage(name, packet('transfer', 123, '晚安'));
    p.stage(name, card('sticker', '鸡仔', image));
    p.stage(name, card('voice', '等我一下', sound, 5));
    p.stage(name, card('photo', '一朵花', image));
    p.attach();
    assert.equal(calls.length, 0);
    assert.doesNotMatch(story(), /还给你|鸡仔|等我一下|一朵花/);
    await p.send(name);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].quietImage, null);
    assert.match(calls[0].quietPrompt, /引用阿晏.*开门买路财.*还给你.*好运.*晚安.*鸡仔.*等我一下.*一朵花/);
    assert.doesNotMatch(calls[0].quietPrompt + story(), /jjphone-test|base64/);
    assert.deepEqual(
        history()
            .slice(0, 4)
            .map((e) => e.receipt),
        [undefined, undefined, 'accept', 'refund'],
    );
    assert.equal(history().at(-2).format, 'sticker');
    assert.equal(history().at(-1).seconds, 3);
    assert.equal(p.change(name, history()[2].id, 'recall'), false);
    assert.match(story(), /已退回/);
    assert.equal(d.queue.length, 0);
});
test('撤回自己的消息使引用、表情回应与收藏同步失效，后续提示不再包含原文', async () => {
    const { p, history, story, calls } = setup();
    p.stage(name, '秘密台词');
    await p.send(name);
    const id = history()[1].id;
    assert.equal(p.change(name, history()[0].id, 'recall'), false);
    p.toggleStar(name, id);
    p.change(name, id, 'react', '❤️');
    p.draft(name).quote = id;
    p.stage(name, '第二句');
    await p.send(name);
    assert.match(story(), /秘密台词/);
    assert.ok(p.change(name, id, 'recall'));
    p.attach();
    assert.doesNotMatch(story(), /秘密台词/);
    assert.match(story(), /撤回.*|已失效/);
    assert.equal(p.db.stars.length, 0);
    assert.equal(calls.length, 2);
});
test('语音播放记录去重，无权替其他联系人回执', () => {
    const { p, history } = setup([], '[语音] 早安');
    const [voice] = history();
    assert.equal(applyAction({ op: 'listen', from: user, to: '路人', owner: user }, voice), false);
    assert.ok(p.change(name, voice.id, 'listen'));
    assert.equal(p.change(name, voice.id, 'listen'), false);
    p.attach();
    assert.equal(history()[0].played, true);
});
test('头像随用户人设变化，自定义头像优先，切换存档后互相隔离', () => {
    const { p, c } = setup();
    p.persona = { user_avatar: 'bird.png' };
    assert.match(avatar(user, p), /type=persona.*bird.png/);
    p.profile(user, true).avatar = image;
    p.profile(name, true).avatar = '/user/files/jjphone-npc.png';
    assert.match(avatar(user, p), /jjphone-test001/);
    assert.match(avatar(name, p), /jjphone-npc/);
    p.save();
    c.chatMetadata = {};
    c.chatId = 'new';
    p.attach();
    p.persona.user_avatar = 'owl.png';
    assert.match(avatar(user, p), /owl.png/);
    assert.doesNotMatch(avatar(name, p), /jjphone-npc/);
});
test('只传明确勾选的照片，禁止远程媒体和模型内嵌网址自动加载', async () => {
    assert.equal(fileUrl(image), image);
    assert.equal(fileUrl(sound), '');
    assert.equal(fileUrl(sound, true), sound);
    for (const url of [
        'https://example.org/a.jpg',
        '/user/files/jjphone-../x.jpg',
        'javascript:alert(1)',
        '/user/files/jjphone-abc.svg',
    ]) {
        assert.equal(fileUrl(url), '');
        await assert.rejects(visionInput([{ ...card('photo', '', url), vision: true }]));
    }
    const e = decode('[图片] https://example.org/a.jpg <img src=x>');
    assert.doesNotMatch(cardHtml(e, 'id', {}), /<img/);
    const { p, calls } = setup();
    p.stage(name, { ...card('photo', '明信片', image), vision: true });
    await p.send(name);
    assert.equal(calls[0].quietImage, image);
    assert.doesNotMatch(calls[0].quietPrompt, /jjphone-test/);
});
test('附带引用的待发文字可以编辑，附件可单独删除，不丢输入框草稿', () => {
    const { p, history } = setup();
    const d = p.draft(name);
    d.quote = history()[0].id;
    p.stage(name, '一');
    p.stage(name, card('photo', '二', image));
    p.unstage(name, 0);
    assert.equal(d.quote, history()[0].id);
    p.stage(name, '修改');
    d.text = '还没写完';
    p.unstage(name, 1);
    assert.equal(d.text, '还没写完');
    assert.equal(d.queue.length, 1);
    assert.equal(d.queue[0].text, '修改');
});
test('失败保留全部待发，不把付款写成成功', async () => {
    const { p, history, c } = setup(['[领取] 5']);
    p.stage(name, packet('red', 100, '测试'));
    await p.send(name);
    assert.equal(history().length, 1);
    assert.equal(p.draft(name).queue.length, 1);
    c.generateQuietPrompt = async () => {
        throw Error('网络错误');
    };
    await p.send(name);
    assert.equal(p.draft(name).queue[0].cents, 100);
});

test('未听语音只显示红点和语音条，转文字保留未听状态，只有成功播放后才记录一次', () => {
    const { p, history } = setup([], '[语音 6秒] 早上好 <b>亲爱的</b>');
    const [e] = history();
    const v = { p, transcripts: new Set() };
    const render = () => cardHtml(history()[0], e.id, v);
    assert.match(render(), /class="unplayed"/);
    assert.doesNotMatch(render(), /data-act="transcript"|voice-text|转文字/);
    assert.doesNotMatch(render(), /早上好/);
    assert.doesNotMatch(cardHtml({ ...e, from: user, to: name }, e.id, v), /unplayed/);
    v.transcripts.add(e.id);
    assert.match(render(), /class="caption" data-act="transcript"/);
    assert.doesNotMatch(render(), /voice-text/);
    assert.match(render(), /早上好 &lt;b&gt;/);
    assert.match(render(), /unplayed/);
    assert.equal(history()[0].played, undefined);
    p.pending = {};
    assert.equal(p.change(name, e.id, 'listen'), true);
    assert.equal(p.change(name, e.id, 'listen'), false);
    p.pending = null;
    p.attach();
    assert.doesNotMatch(render(), /unplayed/);
});
