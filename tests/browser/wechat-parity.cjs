// Same user actions from the launcher and from a paragraph. Optionally set
// PHONE_REFERENCE_DIR to a checkout of v0.20.8 for the original launcher.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const current = path.resolve(__dirname, '../..');

async function run(browser, directory, embedded) {
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://local.test') return route.abort();
        if (url.pathname === '/') return route.fulfill({
            contentType: 'text/html',
            body: '<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<style>body{margin:0}#chat{height:790px;overflow:auto}.mes{padding:14px}</style><div id="chat"></div>',
        });
        if (url.pathname.startsWith('/user/files/')) return route.fulfill({
            contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"></svg>',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg|svg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(directory, url.pathname) });
    });
    await page.goto('http://local.test/');
    const result = await page.evaluate(async embedded => {
        const { connect } = await import('/index.js');
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const chat = document.getElementById('chat');
        const rows = [], bus = {}, ctx = {
            name1:'小迟', name2:'沈砚', chatId:'A', chatMetadata:{},
            extensionSettings:{ jijiIPhone:{auto:false, embeddedPhone:false, scene:true, inlineSize:1} },
            eventTypes:new Proxy({}, {get:(_, name)=>name}), eventSource:{on:(name, fn)=>{bus[name]=fn}},
            generateQuietPrompt:async()=>JSON.stringify({messages:['好的，路上小心。','带上伞。','到了告诉我。']}),
            chat:rows,
        };
        function add(text, event) {
            const i = rows.length;
            const mes = '<p>' + text + '</p><!--JJPHONE ' + JSON.stringify(event) + '--><p>他走出门去。</p>';
            rows.push({name:ctx.name2,send_date:'t'+i,mes});
            chat.insertAdjacentHTML('beforeend','<div class="mes" mesid="'+i+'"><div class="mes_text">'+mes+'</div></div>');
        }
        const author = ctx.name2;
        add('她发了新的动态。',{type:'moment',from:'小雨',text:'小雨的画展'});
        add('他的朋友圈更新了。',{type:'moment',from:author,text:'出发看海',image:'海边的日落',
            comments:[{from:'小雨',text:'带上我。'}]});
        add('有人给她发消息。',{type:'msg',from:'小雨',text:'展览见'});
        add('收到一条好友申请。',{type:'friendRequest',from:'林夕',text:'书展上见过。'});
        add('手机又亮了一次。',{type:'msg',from:author,text:'到哪里了？'});
        const {ui,p} = connect(()=>ctx, await (await fetch('/phone.css')).text());
        p.setup({auto:false,wallpapers:['/user/files/jjphone-cover.jpg']});
        await frame();
        const host = embedded ? chat.querySelector('.mes:last-child [data-jiji-scene]') : ui.host;
        const unopened = p.unbox().map(e=>e.kind+'-'+e.from).sort();
        if (embedded) host.scrollIntoView({block:'center'});
        else { ui.show('home'); ui.go('chat',author); }
        const root = host.shadowRoot;
        for (let t=0; t<20 && !root.querySelector('#draft'); t++) await frame();
        const get = sel => {
            const node = root.querySelector(sel);
            if (!node) throw Error('Missing '+sel+' on '+root.querySelector('.device').dataset.route);
            return node;
        };
        const act = async (name, prefix = '', arg) => {
            const el = get(prefix + '[data-act="' + name + '"]'+(arg == null ? '' : '[data-arg="'+arg+'"]'));
            if (el.disabled) throw Error('Disabled '+name);
            el.click();
            await frame();
        };
        const input = (sel, text) => {
            const el = get(sel);
            el.focus({preventScroll:true});
            el.value = text;
            el.dispatchEvent(new Event('input',{bubbles:true}));
        };
        const menus = {}, state = {unopened};
        const capture = (name, sel) => {
            menus[name] = Array.from(get(sel).querySelectorAll('[data-act]'), el => el.dataset.act).sort();
        };
        const counts = () => p.unbox().map(e=>e.kind+'-'+e.from).sort();
        const context = async (selector, name) => {
            get(selector).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));
            await frame();
            capture(name,'.sheet');
        };
        get('#draft').focus({preventScroll:true});
        await frame();
        state.open = counts();
        capture('chat','.page');
        await act('plus'); capture('attachments','.tray'); await act('plus');
        await act('faces'); capture('emoji','.tray');
        await act('tab','', 'pack'); capture('stickers','.tray');
        await act('tab','', 'custom'); capture('imports','.tray');
        await act('faces');
        await context('.dialogue [data-msg]','longPress');
        await act('quote');
        input('#draft','还有五分钟');
        await act('send');
        await context('[data-msg="draft-0"]','draft');
        await act('cancel','.sheet ');
        await act('send');
        for (let n=0;n<25 && p.pending;n++) await frame();
        await frame();
        state.chat = p.history(author).map(e => [e.from,e.text,!!e.quote]);
        state.afterReply = counts();
        await context('.brow.out [data-msg]','outgoing'); await act('cancel','.sheet ');
        await context('.brow:last-child [data-msg]','incoming'); await act('star');
        await context('.brow:last-child [data-msg]','starred'); await act('react','','🥺');
        state.starAndReaction = [p.db.stars.length,p.history(author).at(-1).reaction];
        await act('details'); capture('details','.page');
        await act('toggle','', 'pin'); await act('toggle','', 'muted');
        state.options = [p.profile(author).pin,p.profile(author).muted];
        await act('bg'); await act('album-photo'); get('.album-apply').click(); await frame();
        state.background = p.profile(author).background;
        await act('history'); input('#filter','带上伞');
        await act('locate','[data-find]:not([hidden]) ');
        state.located = !!root.querySelector('.dialogue .flash');
        await act('profileMoments','.brow ');
        capture('profileMoments','.page');
        state.profileRead = counts();
        await act('avatar','.cover '); capture('avatar','.sheet '); await act('cancel','.sheet ');
        await act('momentCover'); await act('album-photo'); get('.album-apply').click(); await frame();
        state.cover = p.profile(author).momentCover;
        await act('like','article '); await act('like','article ');
        await act('comment','article '); input('#entry','好漂亮'); await act('submit');
        await act('replyMoment','article '); input('#entry','一起来吧'); await act('submit');
        await act('back');
        await act('back');
        state.afterSearch = get('.device').dataset.route;
        await act('me'); await act('stars');
        await act('locate','[data-find] ');
        state.fromStars = [get('header strong').textContent,!!root.querySelector('.dialogue .flash')];
        await act('back');
        state.afterStars = get('.device').dataset.route;
        await act('chat','',author);
        await context('.brow:last-child [data-msg]','forwardSource');
        await act('forward'); await act('sendTo','','小雨');
        state.forward = [get('header strong').textContent,p.draft('小雨').queue[0].text];
        await act('back');
        state.afterForward = get('.device').dataset.route;
        await act('chat','', '小雨');
        state.otherRead = counts();
        await act('plus'); await act('place'); input('#desc','图书馆南门'); await act('sendPlace');
        await act('plus'); await act('contact'); await act('share','',author);
        state.queued = p.draft('小雨').queue.map(e=>[e.format||'text',e.text]);
        await act('back');
        await act('newFriends');
        await act('verifyFriend'); capture('request','.sheet');
        await act('acceptFriend');
        state.friend = [get('header strong').textContent,p.contacts().includes('林夕')];
        await act('back');
        await act('new'); input('#entry','南星'); await act('submit');
        state.contact = [get('header strong').textContent,p.contacts().includes('南星')];
        await act('back');
        await act('discover'); await act('moments');
        state.feedRead = counts();
        capture('moments','.page');
        await act('publish'); input('#entry','今天的风很好。'); await act('submit');
        state.posts = p.timeline.stream.filter(e=>['moment','like','comment'].includes(e.kind))
            .map(e=>[e.kind,e.from,e.text,e.replyTo||'',e.on??null]);
        state.ownPost = get('article p').textContent;
        await act('back'); await act('list'); await act('chat','',author);
        state.reopened = Array.from(root.querySelectorAll('.dialogue [data-msg]'),el=>el.textContent);
        await act('back');
        state.inlineOnly = embedded ? ui.device.hidden && host.isConnected : true;
        if (embedded) {
            // A second phone can show a list while the other is composing.
            // Passive paragraph renders must not count as opening a thread.
            const check = (ok, what) => { if (!ok) throw Error(what); };
            const row = () => get('[data-act="chat"][data-arg="沈砚"] .lines span').textContent;
            input('#filter','下午见');
            ui.show('home'); ui.go('chat',author);
            const field = ui.$('#draft');
            field.value = '下午见';
            field.dispatchEvent(new Event('input',{bubbles:true}));
            await frame();
            check(row() === '[草稿] 下午见','Typed draft did not reach inline list: '+row());
            check(get('#filter').value === '下午见' && !get('[data-act="chat"][data-arg="沈砚"]').closest('[data-find]').hidden,
                'List search reset or did not match the new draft');
            ui.$('[data-act="send"]').click();
            await frame();
            check(row() === '[草稿] 下午见','Staged draft disappeared: '+row());
            p.stage(author,'新的待发');
            await frame();
            check(row() === '[草稿] 新的待发','Staged draft did not reach inline list: '+row());
            ui.hide();
            input('#filter','');
            await act('chat','',author);
            check(get('[data-msg="draft-1"]').textContent.includes('新的待发'),'Missing queue on entry');
            p.setup({auto:true});
            add('对方又补了一句。',{type:'msg',from:author,text:'下午记得带伞'});
            p.sync(rows.length-1,true);
            await frame();
            check(!counts().includes('msg-'+author) && !ui.noticeGroups.size,'Duplicate notice for open conversation');
            add('同事发来了消息。',{type:'msg',from:'阿杰',text:'请确认时间'});
            p.sync(rows.length-1,true);
            await frame();
            check(counts().includes('msg-阿杰'),'Unread cleared by a passive phone');
            check(ui.noticeGroups.has('chat:阿杰'),'Missing notice for the other contact');
            await act('back'); await act('chat','','阿杰');
            check(!counts().includes('msg-阿杰'),'Second thread not marked read');
            chat.lastElementChild.remove();
            rows.pop(); p.sync();
            await frame();
            check(get('.device').dataset.route === 'list','Chat no longer on this branch stayed open');
        }
        return {menus,state};
    },embedded);
    assert.deepEqual(errors,[]);
    await page.close();
    return result;
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        const baseline = await run(browser, process.env.PHONE_REFERENCE_DIR || current, false);
        const launcher = process.env.PHONE_REFERENCE_DIR ? await run(browser,current,false) : baseline;
        const inline = await run(browser,current,true);
        for (const [name,result] of Object.entries({launcher,inline})) {
            for (const section of ['menus','state']) for (const [key,expected] of Object.entries(baseline[section])) {
                const actual = result[section][key];
                if (JSON.stringify(expected)!==JSON.stringify(actual)) console.error(name,section,key,{expected,actual});
            }
            assert.deepEqual(result,baseline);
        }
        assert.equal(inline.state.unopened.length,5);
        assert.equal(inline.state.open.length,4);
        assert.deepEqual(inline.state.afterReply,inline.state.open);
        assert.equal(inline.state.chat.length,5);
        assert.equal(inline.state.chat[1][2],true);
        assert.equal(inline.state.afterSearch,'list');
        assert.deepEqual(inline.state.starAndReaction,[1,'🥺']);
        assert.deepEqual(inline.state.fromStars,['沈砚',true]);
        assert.equal(inline.state.afterStars,'list');
        assert.equal(inline.state.queued.length,3);
        assert.equal(inline.state.reopened.length,5);
        assert.equal(inline.state.afterForward,'list');
        assert.deepEqual(inline.state.forward,['小雨','到了告诉我。']);
        assert.deepEqual(inline.state.friend,['林夕',true]);
        assert.deepEqual(inline.state.contact,['南星',true]);
        assert.equal(inline.state.located,true);
        assert.equal(inline.state.ownPost,'今天的风很好。');
        assert.deepEqual(inline.state.feedRead,[]);
        console.log('WeChat and Moments parity OK',Object.keys(inline.menus).length,'menus,',Object.keys(inline.state).length,'state checks');
    } finally {
        await browser.close();
    }
})().catch(e=>{console.error(e);process.exitCode=1;});
