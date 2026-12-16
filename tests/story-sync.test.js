import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { parseEvents } from '../engine.js';
import { wallet } from '../ledger.js';
import { setOpening } from '../wallet.js';

const tag = (value) => '<!--JJPHONE ' + JSON.stringify(value) + '-->';
const photo = { type: 'photo', from: '角色', text: '海边自拍' };
const moment = { type: 'moment', from: '角色', text: '海边', image: 'last' };
function fixture(t) {
    const ctx = {
        name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {}, extensionSettings: {},
        chat: [{ name: '沈砚', mes: '开始。', send_date: 't0' }],
        generateQuietPrompt: async () => JSON.stringify(ctx.reply),
    };
    const p = new Phone(() => ctx);
    const calls = [];
    p.prefs.autoDraw = true;
    globalThis.jijiDrawgen = {
        draw: async (description) => {
            calls.push(description);
            return { image: '/user/files/jjphone-sea-' + calls.length + '.png' };
        },
    };
    t.after(() => delete globalThis.jijiDrawgen);
    const floor = (data) => {
        const mes = typeof data === 'string' ? data : tag(data);
        ctx.chat.push({ name: p.main, mes, send_date: 't' + ctx.chat.length });
        p.sync(ctx.chat.length - 1, true);
        return p.studio.chain;
    };
    const send = async (text, reply) => {
        ctx.reply = reply;
        assert.ok(p.stage(p.main, text));
        await p.send(p.main);
        await p.studio.chain;
    };
    return { ctx, p, calls, floor, send, posts: () => [...p.timeline.moments.values()] };
}

test('思考、画室素材、代码示例不发圈也不触发画室，保留文末真实注释里的 JSON 围栏', async (t) => {
    const { p, floor, calls, posts } = fixture(t);
    const example = tag({ ...moment, image: '示例' });
    const fence = '\x60'.repeat(3);
    for (const [open, close] of [
        ['<think>', '</think>'], ['<analysis>', '</analysis>'], ['<draw>', '</draw>'],
        ['image###', '###'], [fence + 'json\n', '\n' + fence], ['<pre>', '</pre>'],
    ]) {
        await floor(open + example + close + '他没有操作手机。');
        assert.deepEqual([posts().length, p.unbox().length, calls.length], [0, 0, 0], open);
    }
    const real = JSON.stringify({ ...moment, image: '真实配图' });
    await floor('<think>' + example + '</think>正文。<!--JJPHONE ' + fence + 'json\n' + real + '\n' + fence + '-->');
    assert.deepEqual(posts().map((post) => post.note), ['真实配图']);
    assert.equal(calls.length, 1);
});

test('新图描述优先于“照片”和引用，不把普通发图请求当成原图指代', async (t) => {
    const { p, send, posts, calls } = fixture(t);
    await send('自拍', { messages: ['[图片] 海边自拍'] });
    p.draft(p.main).quote = p.history(p.main).at(-1).id;
    await send('在家拍一张热茶的照片发朋友圈', { moment: { text: '茶', image: '杯子中盛满热茶' } });
    assert.equal(posts()[0].note, '杯子中盛满热茶');
    assert.equal(posts()[0].photoId, undefined);
    assert.equal(calls.length, 2);
    await send('发张照片到朋友圈', { moment: { text: '好天气' } });
    assert.equal(posts()[1].media, undefined);
    await send('拍张照片发朋友圈', { messages: ['发好了。'] });
    assert.equal(posts().length, 2);
    await send('把这张发朋友圈', { moment: { text: '旧照' } });
    assert.equal(posts()[2].note, '海边自拍');
    assert.equal(calls.length, 2);
});

test('删除聊天照片只保留已发布的配图，重载后新发圈不能复用', async (t) => {
    const { p, floor, posts, calls } = fixture(t);
    await floor(photo);
    await floor(moment);
    const { media, photoId } = posts()[0];
    assert.ok(media && photoId);
    assert.ok(p.deleteMessage(p.main, photoId));
    p.attach();
    await floor({ ...moment, text: '后来' });
    assert.equal(p.history(p.main).length, 0);
    assert.equal(posts()[0].media, media);
    assert.equal(posts()[0].photoId, undefined);
    assert.equal(posts()[1].media, undefined);
    assert.equal(posts()[1].note, undefined);
    assert.equal(calls.length, 1);
});

test('旧存档删除过的照片保留已有发圈记录，迁移后不能再引用', async (t) => {
    const { p, floor, posts } = fixture(t);
    await floor(photo);
    await floor(moment);
    const { media, photoId } = posts()[0];
    p.db.deletedMessages.push({ id: photoId, from: p.main, owner: p.me });
    p.attach();
    await floor({ ...moment, text: '新动态' });
    p.attach();
    assert.deepEqual(posts().map((e) => e.media), [media, undefined]);
});

for (const reply of ['[图片] 山谷', '晚安。']) {
    test('后续正文的朋友圈不随私聊重 roll 改图，重生成回复为' + reply, async (t) => {
        const { ctx, p, floor, send, posts } = fixture(t);
        await send('自拍', { messages: ['[图片] 海边自拍'] });
        await floor(moment);
        const first = posts()[0];
        await p.studio.draw(first.id);
        const before = posts()[0];
        assert.notEqual(before.media, first.media);
        assert.ok(before.media && before.photoId);
        ctx.reply = { messages: [reply] };
        await p.reroll(p.main);
        await p.studio.chain;
        p.attach();
        assert.ok(p.history(p.main).at(-1).text.includes(reply.replace('[图片] ', '')));
        assert.equal(posts()[0].media, before.media);
        assert.equal(posts()[0].note, before.note);
        assert.equal(posts()[0].photoId, undefined);
        await floor({ ...moment, text: '下一条' });
        assert.equal(posts()[1].note, reply.includes('山谷') ? '山谷' : undefined);
        ctx.reply = { messages: ['重试一次。'] };
        await p.reroll(p.main);
        assert.equal(posts()[0].media, before.media);
        ctx.chat[0].mes = '切换剧情';
        p.sync();
        assert.equal(posts()[0].media, undefined);
    });
}

test('同楼标注按人、内容和次数配对，保留另外的微信、转账与同文不同收件人', () => {
    const parse = (mes, is_user = false) => parseEvents({ mes, is_user }, '小迟', '沈砚');
    const text = '沈砚发来一条微信：“到了。”';
    const marked = tag({ type: 'msg', from: '角色', text: '到了。' });
    assert.deepEqual(parse(text + '沈砚给你转了50元。' + marked).map((e) => e.text), ['到了。', '[转账] 50']);
    assert.equal(parse(text + '沈砚发来一条微信：“晚安。”' + marked).length, 2);
    assert.equal(parse(text + text + marked).length, 2);
    const outgoing = parse('我给小鱼发了条微信：“晚安。”我给小雨发了条微信：“晚安。”', true);
    assert.deepEqual(outgoing.map((e) => e.to), ['小鱼', '小雨']);
    const transfer = tag({ type: 'transfer', from: '角色', amount: 50 });
    const money = parse('沈砚给你转了50元。沈砚给你转了60元。' + transfer);
    assert.deepEqual(money.map((e) => e.text), ['[转账] 50', '[转账] 60']);
});

for (const [delivered, refunded] of [['已送达', '已退款'], ['已签收', '退款完成']]) {
    test('钱包原单' + delivered + '后允许售后，' + refunded + '只退一次且剧情回退可还原', async (t) => {
        const { p, ctx, floor } = fixture(t);
        const w = p.world;
        setOpening(p, '100');
        w.adjust('food', 'food-basket', 1);
        const order = w.checkout('food', w.cart('food').signature, p.me, '', '', 'wallet');
        const update = (status) => floor({ type: 'food', order, status });
        await update('配送中');
        await update(delivered);
        await update('退款中');
        assert.equal(wallet(p).balance, 6800);
        assert.equal(w.orders('food')[0].status, '退款中');
        await update(refunded);
        await update(refunded);
        await update('配送中');
        assert.equal(w.orders('food')[0].status, refunded);
        assert.equal(wallet(p).balance, 10000);
        assert.equal(w.events('food').filter((e) => e.status === refunded).length, 1);
        const story = structuredClone(ctx.chat);
        p.intercept(story, 16000, 'normal');
        // The two rejected updates must leave the refund on its own floor.
        assert.match(story.at(-3).mes, /已退回微信钱包/);
        assert.doesNotMatch(story.slice(-2).map((row) => row.mes).join(''), /微信钱包/);
        ctx.chat.splice(-3);
        p.sync();
        assert.equal(wallet(p).balance, 6800);
    });
}

test('收件人可在微信跟进送达后的原单，退款失败、部分退款都不能全额入账', async (t) => {
    const { p, floor, send } = fixture(t);
    const w = p.world;
    setOpening(p, '100');
    w.adjust('food', 'food-basket', 1);
    const order = w.checkout('food', w.cart('food').signature, p.main, '', '', 'wallet');
    const status = (status) => ({ type: 'food', order, status });
    await floor(status('已送达'));
    await send('怎么样了', { messages: ['我看看'], apps: [status('退款失败')] });
    assert.equal(wallet(p).balance, 6800);
    await floor(status('部分退款成功'));
    assert.equal(wallet(p).balance, 6800);
    await send('退回来了吗', { messages: ['退了'], apps: [status('退款完成')] });
    assert.equal(w.orders('food')[0].status, '退款完成');
    assert.equal(wallet(p).balance, 10000);
    assert.equal(wallet(p).rows.length, 1);
});

for (const remove of ['删除', '重生成']) {
    test('画室返回前' + remove + '微信原图，结果只交给已发布的朋友圈', async (t) => {
        const { p, ctx, floor, posts } = fixture(t);
        let release, ready;
        const pending = new Promise((resolve) => { release = resolve; });
        const started = new Promise((resolve) => { ready = resolve; });
        globalThis.jijiDrawgen.draw = () => {
            ready();
            return pending;
        };
        ctx.reply = { messages: ['[图片] 海边自拍'] };
        p.stage(p.main, '自拍');
        await p.send(p.main);
        await started;
        floor(moment);
        const id = posts()[0].photoId;
        assert.ok(id);
        if (remove === '删除') assert.ok(p.deleteMessage(p.main, id));
        else {
            ctx.reply = { messages: ['晚安。'] };
            await p.reroll(p.main);
        }
        floor({ ...moment, text: '不相关的后续动态' });
        const image = '/user/files/jjphone-pending.png';
        release({ image });
        await p.studio.chain;
        p.attach();
        assert.equal(p.timeline.messages.has(id), false);
        assert.deepEqual(posts().map((e) => e.media), [image, undefined]);
    });
}
