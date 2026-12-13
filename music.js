import { preview } from './messages.js';
import { btn, esc, icon, avatar } from './art.js';
import { logos } from './app-art.js';
import { Player, neteaseURL, songTitle } from './player.js';

const control = (action, label, glyph, size = 22, cl = '') => btn('m-' + action, label, icon(glyph, size), '', cl);
const duration = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const row = (action, label, ico, arg = '') => btn('m-' + action, label, icon(ico, 19) + esc(label), arg, 'm-row');
const modeNames = ['列表循环', '单曲循环', '随机播放'];
const installURL = 'https://github.com/fly6969321/jijiphone/tree/main/music-server';

export class Music {
    constructor(v) {
        this.v = v;
        this.p = v.p;
        this.sheetId = 0;
        this.player = new Player(
            v.p,
            (action, args) => this.request(action, args),
            () => this.update(),
            (msg) => v.tip(msg),
        );
        const audio = this.player.audio;
        audio.ontimeupdate = audio.ondurationchange = () => this.progress();
        v.root.addEventListener('input', (e) => {
            const el = e.target;
            if (el.id === 'm-seek' && Number.isFinite(audio.duration)) {
                audio.currentTime = (audio.duration * Number(el.value)) / 1000;
                this.progress();
            }
        });
        v.root.addEventListener('change', (e) => {
            if (e.target.id === 'm-files' && e.target.files.length && !this.p.guest)
                this.player.local(e.target.files);
        });
        v.root.addEventListener('keydown', (e) => {
            if (e.target.id === 'm-query' && e.key === 'Enter' && !e.isComposing) {
                e.preventDefault();
                this.act('m-search');
            }
        });
    }
    reset() {
        this.cancelSheet();
        this.target = '';
        this.checked = false;
        this.nick = '';
        this.player.reset();
    }
    enter(who) {
        this.target = who || this.player.partner || this.p.contacts()[0] || '';
        // Just check the local session. No request to NetEase until the user asks.
        if (!this.checked && !this.p.guest) {
            this.checked = true;
            const serial = this.p.serial;
            this.request('status')
                .then((data) => {
                    if (this.p.serial === serial && this.v.sheet.hidden && data.loggedIn && !this.nick) {
                        this.nick = data.nickname;
                        if (this.v.route === 'music') this.update();
                    }
                })
                .catch(() => {
                    /* Optional plugin. Local files still work. */
                });
        }
    }
    get partner() {
        return this.player.partner || (this.player.valid(this.target) ? this.target : this.p.contacts()[0]);
    }
    update() {
        const v = this.v;
        if (v.device.hidden) return;
        // Leave a draft, the IME composition and chat scroll position alone on track changes.
        if (v.route === 'chat') {
            const html = this.banner(v.who),
                existing = v.$('.m-banner');
            if (existing) existing.outerHTML = html;
            else if (html) v.$('.dialogue')?.insertAdjacentHTML('beforebegin', html);
        } else if (v.route === 'music' || v.route === 'home') v.paint(true);
    }
    progress() {
        const range = this.v.$('#m-seek');
        if (!range) return;
        const audio = this.player.audio;
        const max = Number.isFinite(audio.duration) ? audio.duration : 0;
        const now = audio.currentTime || 0;
        range.value = max ? Math.round((now / max) * 1000) : 0;
        range.style.setProperty('--elapsed', range.value / 10 + '%');
        range.disabled = !max;
        this.v.$('#m-elapsed').textContent = duration(now);
        this.v.$('#m-duration').textContent = duration(max);
    }
    playButton(compact = false) {
        const { playing, loading } = this.player;
        return control(
            'play',
            loading ? '加载中' : playing ? '暂停' : '播放',
            loading ? 'Loader' : playing ? 'Pause' : 'Play',
            compact ? 21 : 27,
            'm-play',
        );
    }
    storySongs() {
        const songs = new Map();
        for (const e of this.p.timeline.stream) {
            if (e.kind !== 'song' || e.owner !== this.p.owner) continue;
            songs.delete(e.text);
            songs.set(e.text, e);
        }
        return [...songs.values()].reverse();
    }
    home() {
        const { track, partner } = this.player;
        const recent = !track && this.storySongs()[0];
        return (
            '<div class="m-widget">' +
            btn(
                'music',
                '网易云音乐',
                '<i class="app">' +
                    logos.music +
                    '</i><span><b>' +
                    esc(track?.title || '网易云音乐') +
                    '</b><small>' +
                    esc(
                        partner
                            ? '和' + partner + '一起听'
                            : track?.artist ||
                                  (track ? '本地音乐' : recent ? '最近 · ' + recent.text : '一起听 · 我的歌单'),
                    ) +
                    '</small></span>',
                '',
                'm-open',
            ) +
            this.playButton(true) +
            control('next', '下一首', 'Next', 19) +
            '</div>'
        );
    }
    banner(who) {
        const { partner, track, playing, loading } = this.player;
        if (!partner || who !== partner) return '';
        return btn(
            'music',
            '返回一起听',
            icon('Headphones', 17) +
                '<span>一起听 · ' +
                esc(track?.title || '等待选歌') +
                (playing || !track ? '' : loading ? ' · 加载中' : ' · 已暂停') +
                '</span>' +
                icon('ChevronRight', 15),
            who,
            'm-banner',
        );
    }
    render() {
        const { track, mode, partner, playing, trial, loading } = this.player;
        const target = this.partner;
        const heard = this.player.lastHeard;
        const reply =
            partner && heard && this.p.history(partner).findLast((e) => !e.recalled && e.musicId === heard);
        const reaction = reply
            ? partner + '：' + preview(reply, this.p.owner)
            : this.p.pending?.music === heard
              ? '正在回复…'
              : this.player.reactionTimer
                ? '正在一起听 · 现在聊聊'
                : '听听' + partner + '怎么说';
        const recent = this.storySongs()[0];
        const cover = neteaseURL(track?.cover);
        const duo = target ? avatar(this.p.me, this.p, 26) + avatar(target, this.p, 26) : icon('Headphones', 20);
        const label = partner
            ? '和' + partner + (playing ? '一起听中' : '一起听 · 待播放')
            : target
              ? '和' + target + '一起听'
              : '选择一起听的朋友';
        return `<header class="m-top">${btn('back', '返回', icon('ChevronLeft', 24), '', 'hit')}<strong>网易云音乐</strong>${control('account', '网易云账号', 'UserRound', 22, 'hit')}</header>
        <main class="m-player ${partner ? 'duet' : ''}">
        ${partner ? '<div class="m-duo">' + avatar(this.p.me, this.p, 50) + '<i>' + icon(playing ? 'AudioLines' : 'Headphones', 30) + '</i>' + avatar(partner, this.p, 50) + '</div>' : ''}
        <div class="m-pair">${btn(partner ? 'm-leave' : 'm-join', partner ? '退出一起听' : label, (partner ? '' : duo) + '<span>' + esc(label) + '</span>' + icon(partner ? 'X' : 'Headphones', 16), target || '')}${control('choose', '更换一起听的朋友', 'UsersRound', 18)}</div>
        <div class="m-stage"><div class="m-record ${playing ? 'spinning' : ''}"><div>${cover ? '<img src="' + esc(cover) + '" alt="" referrerpolicy="no-referrer">' : ''}</div></div>
        <svg viewBox="0 0 112 134" class="m-arm ${playing ? 'down' : ''}" aria-hidden="true"><path stroke="#15131652" stroke-width="10" fill="none" d="M32 12 63 65 44 109"/><path stroke="#d0c6bd" stroke-width="6" fill="none" d="M30 9 61 62 42 106"/><path stroke="#fff" stroke-width="1.4" fill="none" d="M28 10 59 62 40 106"/><circle fill="#444043" stroke="#eee7e3" stroke-width="6" cx="30" cy="10" r="9"/><rect width="14" height="31" rx="3" x="36" y="92" fill="#f7efea" transform="rotate(24 43 96)"/></svg></div>
        <div class="m-info"><div><b>${esc(track?.title || '选一首歌吧')}</b><small>${esc(loading ? '正在加载…' : (trial ? '试听 · ' : '') + (track?.artist || (track ? '本地音乐' : '从网易云歌单或本地音乐开始')))}</small></div>
        ${track ? control('share', '分享到微信', 'CornerUpRight', 23) : ''}</div>
        <div class="m-time"><span id="m-elapsed">0:00</span><input type="range" id="m-seek" min="0" max="1000" value="0" aria-label="播放进度"><span id="m-duration">0:00</span></div>
        <div class="m-controls">${control('mode', modeNames[mode], ['RefreshCw', 'RotateCcw', 'Shuffle'][mode], 20)}${control('prev', '上一首', 'Previous', 24)}${this.playButton()}${control('next', '下一首', 'Next', 24)}${control('queue', '播放列表', 'Queue', 21)}</div>
        ${partner && track && this.player.lastHeard ? btn('m-react', reply ? '查看共听消息' : '听听对方怎么说', icon('MessageCircle', 16) + '<span>' + esc(reaction) + '</span>', partner, 'm-react') : ''}
        ${recent ? btn('m-recent', '最近听过', icon('Headphones', 16) + '<span>最近听过 · ' + esc(recent.text) + '</span>' + icon('ChevronRight', 15), '', 'm-react') : ''}
        <div class="m-library">${btn('m-account', '网易云歌单与登录', logos.music + '<span>' + esc(this.nick ? '我的歌单' : '网易云登录') + '</span>')}${btn('m-local', '本地音乐', icon('FileAudio', 19) + '本地音乐')}</div>
        <input id="m-files" type="file" accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg" multiple hidden>
        </main>`;
    }
    async request(action, body = {}) {
        const ctx = this.p.ctx();
        const response = await fetch('/api/plugins/jiji-music/' + action, {
            method: 'POST',
            credentials: 'same-origin',
            redirect: 'error',
            headers: { 'Content-Type': 'application/json', ...ctx.getRequestHeaders?.() },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout?.(28000),
        }).catch(() => null);
        if (!response) throw Error('连接失败，请检查酒馆网络');
        if (response.status === 404 || !response.headers.get('content-type')?.includes('application/json'))
            throw Object.assign(Error('酒馆还没有连接音乐组件'), { missing: true });
        if (response.status === 401) {
            throw Error('登录已过期，请重新扫码');
        }
        if (!response.ok) throw Error('网易云暂时无法连接，请稍后再试');
        return response.json();
    }
    cancelSheet() {
        this.sheetId++;
        clearTimeout(this.timer);
        this.items = [];
        this.page = null;
    }
    sheet(title, html) {
        this.v.tools.sheet(title, html, 'm-sheet');
        return this.sheetId;
    }
    async load(title, action, args, done) {
        const id = this.sheet(title, '<p class="m-note">正在连接…</p>');
        try {
            const data = await this.request(action, args);
            if (id === this.sheetId) done(data);
        } catch (err) {
            if (id !== this.sheetId) return;
            this.sheet(
                title,
                '<p class="m-note">' +
                    esc(err.message) +
                    '</p>' +
                    (err.missing
                        ? '<p class="m-note">网易云扫码需要在酒馆服务端安装叽叽音乐组件。也可以先用本地音乐一起听。</p><a class="m-row" target="_blank" rel="noopener noreferrer" href="' +
                          installURL +
                          '">查看安装步骤</a>'
                        : '') +
                    row('account', '重新连接', 'RefreshCw') +
                    row('local', '选择本地音乐', 'FileAudio'),
            );
        }
    }
    account() {
        return this.load('网易云音乐', 'status', {}, (data) => {
            this.nick = data.loggedIn ? data.nickname : '';
            if (this.nick) return this.library();
            this.sheet(
                '网易云账号',
                '<div class="m-brand">' +
                    logos.music +
                    '网易云音乐</div>' +
                    '<p class="m-note">扫码后可浏览自己的歌单、搜索和播放。登录由当前酒馆服务器上的第三方组件处理，请只在信任的酒馆上使用。</p>' +
                    row('qr', '扫码登录', 'Smartphone') +
                    row('local', '本地音乐', 'FileAudio'),
            );
            this.update();
        });
    }
    qr() {
        return this.load('扫码登录', 'qr', {}, (data) => {
            if (data.loggedIn) {
                this.nick = data.nickname;
                return this.library();
            }
            if (!/^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(data.qr)) throw Error('二维码获取失败');
            const id = this.sheet(
                '扫码登录',
                '<img alt="网易云登录二维码" class="m-qr" src="' +
                    data.qr +
                    '">' +
                    '<p class="m-note" id="m-state">用网易云音乐扫一扫，在 App 内确认登录</p>' +
                    '<a class="m-row" href="' +
                    data.qr +
                    '" download="music-login.png">保存二维码到本机</a>' +
                    '<p class="m-note">同一台手机可从扫一扫中选择相册。登录码请勿转发，用完请删除。</p>',
            );
            const expires = Date.now() + 180000;
            const check = async () => {
                if (id !== this.sheetId) return;
                try {
                    const state = Date.now() < expires ? await this.request('check') : { code: 800 };
                    if (id !== this.sheetId) return;
                    if (state.loggedIn) {
                        this.nick = state.nickname;
                        this.library();
                        return;
                    }
                    if (state.code === 800) throw Error('二维码已过期');
                    if (state.code === 802) this.v.$('#m-state').textContent = '已扫码，请在网易云音乐中确认';
                    this.timer = setTimeout(check, 2400);
                } catch (err) {
                    if (id === this.sheetId)
                        this.sheet(
                            '扫码登录',
                            '<p class="m-note">' +
                                esc(err.message) +
                                '</p>' +
                                row('qr', '重新获取二维码', 'RefreshCw'),
                        );
                }
            };
            this.timer = setTimeout(check, 2300);
        });
    }
    library() {
        this.sheet(
            this.nick + ' · 网易云音乐',
            '<div class="m-search"><input id="m-query" maxlength="64" placeholder="歌曲、歌手" aria-label="搜索歌曲" enterkeyhint="search">' +
                control('search', '搜索', 'Search') +
                '</div>' +
                row('lists', '我的歌单', 'Queue') +
                row('logout', '退出网易云登录', 'UserRound'),
        );
        this.update();
    }
    rows(items, action) {
        return items
            .map((t, i) => {
                const cover = neteaseURL(t.cover);
                const current = t === this.player.track;
                return btn(
                    'm-' + action,
                    t.title,
                    (cover
                        ? '<img referrerpolicy="no-referrer" src="' + esc(cover) + '" alt="">'
                        : icon(current ? 'AudioLines' : action === 'list' ? 'Queue' : 'FileAudio')) +
                        '<span>' +
                        esc(t.title) +
                        '<small>' +
                        esc(t.artist || '本地音乐') +
                        '</small></span>' +
                        icon(action === 'list' ? 'ChevronRight' : 'Play', 16),
                    i,
                    'm-song' + (current ? ' m-current' : ''),
                );
            })
            .join('');
    }
    browse(type, title, args = {}, offset = 0) {
        return this.load(title, type, { ...args, offset }, (data) => {
            const back = row(
                type === 'tracks' ? 'lists' : 'library',
                type === 'tracks' ? '返回歌单' : '返回我的音乐',
                'ChevronLeft',
            );
            this.sheet(
                title,
                back +
                    (this.rows(data.items, type === 'lists' ? 'list' : 'select') ||
                        '<p class="m-note">这里暂时没有内容</p>') +
                    '<div class="m-pager">' +
                    (offset ? row('page', '上一页', 'ChevronLeft', -30) : '') +
                    (data.more ? row('page', '下一页', 'ChevronRight', 30) : '') +
                    '</div>',
            );
            this.items = data.items;
            this.page = { type, title, args, offset };
        });
    }
    act(action, arg = '') {
        const v = this.v,
            p = this.p,
            player = this.player;
        if (!p.current()) {
            p.attach();
            v.show('home');
            return v.tip('已切换聊天，请重新选择共听对象');
        }
        if (p.guest || !p.enabled) return v.tip('请在自己的手机上操作');
        switch (action) {
            case 'm-chat':
                if (!player.join(v.who)) return v.tip('无法加入，请检查当前联系人');
                return v.go('music', v.who);
            case 'm-react':
                if (
                    arg === player.partner &&
                    player.lastHeard &&
                    (p.pending?.music === player.lastHeard ||
                        p.history(arg).some((e) => e.musicId === player.lastHeard))
                )
                    return v.go('chat', arg);
                if (p.pending) return v.tip('正在等待回复');
                if (arg === player.partner && player.lastHeard) {
                    v.go('chat', arg);
                    return p.send(arg, player.lastHeard);
                }
                return;
            case 'm-local': {
                v.dismiss();
                const input = v.$('#m-files');
                input.value = '';
                input.click();
                return;
            }
            case 'm-account':
                return this.account();
            case 'm-library':
                return this.library();
            case 'm-qr':
                return this.qr();
            case 'm-logout':
                if (player.track && !player.track.local) player.clear();
                this.nick = '';
                this.update();
                return this.load('退出网易云', 'logout', {}, () => {
                    v.dismiss();
                    v.tip('已退出网易云');
                });
            case 'm-lists':
                return this.browse('lists', '我的歌单');
            case 'm-list': {
                const item = this.items[+arg];
                if (item) return this.browse('tracks', item.title, { id: item.id });
                return;
            }
            case 'm-recent':
                return this.sheet(
                    '最近听过',
                    this.storySongs()
                        .map((e) => row('storySong', e.text, 'Search', e.id))
                        .join(''),
                );
            case 'm-storySong': {
                const e = this.storySongs().find((s) => s.id === arg);
                if (!e) return;
                const i = player.queue.findIndex(
                    (t) => t.title === e.title && (!e.artist || !t.artist || e.artist === t.artist),
                );
                if (i >= 0) {
                    v.dismiss();
                    return player.select(i);
                }
                const keywords = [e.title, e.artist].filter(Boolean).join(' ').slice(0, 64);
                return this.browse('search', keywords, { keywords });
            }
            case 'm-search': {
                const keywords = v.$('#m-query').value.trim();
                if (!keywords) return v.tip('请输入歌名或歌手');
                return this.browse('search', keywords, { keywords });
            }
            case 'm-page': {
                const { type, title, args, offset } = this.page;
                return this.browse(type, title, args, offset + Number(arg));
            }
            case 'm-select': {
                const tracks = this.items;
                v.dismiss();
                return player.replace(tracks, +arg);
            }
            case 'm-queue':
                if (!player.track) return v.tip('先从网易云或本地选一首歌');
                return this.sheet(
                    '播放列表 · ' + player.queue.length + ' 首',
                    this.rows(player.queue, 'jump') + row('clear', '清空播放列表', 'Trash2'),
                );
            case 'm-clear':
                v.dismiss();
                player.clear();
                this.update();
                return;
            case 'm-jump':
                v.dismiss();
                return player.select(+arg);
            case 'm-mode':
                player.mode = (player.mode + 1) % 3;
                this.update();
                return v.tip(modeNames[player.mode]);
            case 'm-prev':
            case 'm-next':
            case 'm-play':
                if (!player.track) {
                    if (v.route === 'home') return v.go('music');
                    return this.sheet(
                        '选择音乐',
                        row('account', '网易云音乐', 'Headphones') + row('local', '本地音乐', 'FileAudio'),
                    );
                }
                if (action === 'm-play') return player.toggle();
                return player.step(action === 'm-next' ? 1 : -1);
            case 'm-leave':
                return player.leave();
            case 'm-choose':
            case 'm-join':
                if (!p.contacts().length) return v.tip('先添加一个微信联系人');
                if (!arg) return v.tools.contacts('m-join');
                v.dismiss();
                this.target = arg;
                if (!player.join(arg)) return v.tip('无法加入，请检查当前联系人');
                return;
            case 'm-share':
                if (!p.contacts().length) return v.tip('先添加一个微信联系人');
                return v.tools.contacts('m-send');
            case 'm-send':
                if (p.pending) return v.tip('请先等对方回复');
                if (
                    player.track &&
                    player.valid(arg) &&
                    p.stage(arg, { text: '[音乐] ' + songTitle(player.track) })
                ) {
                    this.target = arg;
                    v.go('chat', arg);
                }
        }
    }
}
