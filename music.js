import { recordStage } from './music-stage.js';
import { preview } from './messages.js';
import { btn, esc, icon, avatar } from './art.js';
import { logos } from './app-art.js';
import { Player, neteaseURL } from './player.js';
import {
    LocalMusic,
    defaultLocal,
    musicQuery,
    publicMusic,
    songPage,
    termuxCommand,
    checkMusicStatus,
} from './netease.js';
import { musicShare, songIndex } from './shares.js';

const control = (action, label, glyph, size = 22, cl = '') =>
    btn('m-' + action, label, icon(glyph, size), '', cl);
const duration = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const row = (action, label, ico, arg = '') =>
    btn('m-' + action, label, icon(ico, 19) + esc(label), arg, 'm-row');
const modeNames = ['列表循环', '单曲循环', '随机播放'];
const sources = { public: '内置曲库', local: '本机 API', server: '酒馆组件' };
const installURL = 'https://github.com/fly6969321/jijiphone/tree/main/music-server';

export class Music {
    constructor(v) {
        this.v = v;
        this.p = v.p;
        this.sheetId = 0;
        this.source = ['server', 'local'].includes(v.p.prefs.musicSource) ? v.p.prefs.musicSource : 'public';
        if (this.source === 'local') {
            try {
                this.api = new LocalMusic(v.p.prefs.musicAddress);
            } catch {
                this.source = 'public';
            }
        }
        this.player = new Player(
            v.p,
            (action, args) => this.request(action, args),
            () => this.update(),
            (msg, problem) => {
                if (!problem || v.route !== 'music' || !v.sheet.hidden) v.tip(msg);
            },
        );
        const audio = this.player.audio;
        audio.ontimeupdate = audio.ondurationchange = () => {
            this.progress();
            v.updateStoryMusic?.(true);
        };
        this.bindControls();
    }
    forStory(v) {
        // Share the queue, audio and account. Sheets, search, callbacks and
        // the return address belong to the view that opened the player.
        const view = Object.create(Music.prototype);
        Object.assign(view, { v, p: this.p, player: this.player, sheetId: 0 });
        for (const key of ['api', 'source', 'nick', 'checked'])
            Object.defineProperty(view, key, { get: () => this[key], set: (value) => { this[key] = value; } });
        view.bindControls();
        return view;
    }
    bindControls() {
        const { v, player: { audio } } = this;
        v.root.addEventListener('input', (e) => {
            const el = e.target;
            if (el.id === 'm-address') {
                const field = v.$('#m-command');
                if (field) field.value = termuxCommand(el.value, location.origin);
            }
            if (el.id === 'm-seek' && Number.isFinite(audio.duration)) {
                audio.currentTime = (audio.duration * Number(el.value)) / 1000;
                this.progress();
            }
        });
        v.root.addEventListener('change', (e) => {
            if (e.target.id === 'm-copy' && e.target.files.length)
                return this.player.useCopy(e.target.files[0], Number(e.target.dataset.ticket));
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
        this.sharing = null;
        this.checked = false;
        this.nick = '';
        this.player.reset();
    }
    enter(who) {
        this.target = who || this.player.partner || this.p.contacts()[0] || '';
        // The built-in library does not contact NetEase until the user asks.
        if (!this.checked && !this.p.guest) {
            this.checked = true;
            const serial = this.p.serial,
                source = this.source;
            this.request('status')
                .then((data) => {
                    if (
                        this.p.serial === serial &&
                        source === this.source &&
                        this.v.sheet.hidden &&
                        data.loggedIn &&
                        !this.nick
                    ) {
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
        v.updateStoryMusic?.();
        if (v.device.hidden) return;
        // Leave a draft, the IME composition and chat scroll position alone on track changes.
        if (v.route === 'chat') this.updateBanner(v);
        else if (v.route === 'music') v.paint(true);
    }
    updateBanner(v) {
        const html = this.banner(v.who), existing = v.$('.m-banner');
        if (existing) existing.outerHTML = html;
        else if (html) v.$('.dialogue')?.insertAdjacentHTML('beforebegin', html);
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
    playButton() {
        const { playing, loading } = this.player;
        return control(
            'play',
            loading ? '加载中' : playing ? '暂停' : '播放',
            loading ? 'Loader' : playing ? 'Pause' : 'Play',
            27,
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
    openShare(share) {
        const { v, player } = this;
        if (this.p.guest) return;
        const index = songIndex(player, share);
        if (index < 0 && share.local) return v.tip('这首本地歌曲已离开队列，请重新选择音频');
        v.go('music');
        if (index >= 0) {
            if (index !== player.index) return player.select(index);
            if (!player.playing && !player.loading) return player.toggle();
            return;
        }
        if (/^\d{1,18}$/.test(share.trackId || '')) {
            player.queue.push({ id: share.trackId, title: share.title, artist: share.by });
            return player.select(player.queue.length - 1);
        }
        const keywords = [share.title, share.by].filter(Boolean).join(' ').slice(0, 64);
        return this.browse('search', keywords, { keywords });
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
                (playing || !track
                    ? ''
                    : loading
                      ? ' · 加载中'
                      : this.player.problem
                        ? ' · 未能播放'
                        : ' · 已暂停') +
                '</span>' +
                icon('ChevronRight', 15),
            who,
            'm-banner',
        );
    }
    playbackRow() {
        const { track, problem, serial } = this.player;
        const page = songPage(track?.id);
        if (problem && page)
            return `<div class="m-options">
            <a href="${page}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">网易云打开 ↗</a>
            <label>选本地音频<input id="m-copy" type="file" data-ticket="${serial}" aria-label="为这首歌选择本地音频" accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg,.aac,.opus"></label>
        </div>`;
        return '<div class="m-time"><span id="m-elapsed">0:00</span><input type="range" id="m-seek" min="0" max="1000" value="0" aria-label="播放进度"><span id="m-duration">0:00</span></div>';
    }
    subtitle() {
        const { track, loading, trial, problem, copies } = this.player;
        if (loading) return '正在加载…';
        if (problem === 'risk') return '网易云提示网络风险（-460）';
        if (problem === 'unavailable') return '网易云未提供播放地址';
        if (problem === 'audio') return '音频无法播放，请换一个文件';
        if (!track) return '搜歌、粘贴网易云链接或选择本地音乐';
        const prefix = trial ? '试听 · ' : copies.has(track) ? '本地音频 · ' : '';
        return prefix + (track.artist || (track.local ? '本地音乐' : '网易云音乐'));
    }
    render(extra = '') {
        const { track, mode, partner, playing, problem } = this.player;
        const target = this.partner;
        const heard = this.player.lastHeard;
        const reply =
            partner && heard && this.p.history(partner).findLast((e) => !e.recalled && e.musicId === heard);
        const reaction = reply
            ? partner + '：' + preview(reply, this.p.owner)
            : this.p.pending?.music === heard
              ? '正在回复…'
              : '听听' + partner + '怎么说';
        const recent = this.storySongs()[0];
        const cover = neteaseURL(track?.cover);
        const duo = target
            ? avatar(this.p.me, this.p, 26) + avatar(target, this.p, 26)
            : icon('Headphones', 20);
        const label = partner
            ? '和' + partner + (playing ? '一起听中' : '一起听 · 待播放')
            : target
              ? '和' + target + '一起听'
              : '选择一起听的朋友';
        return `<header class="m-top">${btn('back', '返回', icon('ChevronLeft', 24), '', 'hit')}<strong>网易云音乐</strong>${control('sources', '账号与音乐来源', 'UserRound', 22, 'hit')}</header>
        <main class="m-player ${partner ? 'duet' : ''}">
        ${partner ? '<div class="m-duo">' + avatar(this.p.me, this.p, 50) + '<i>' + icon(playing ? 'AudioLines' : 'Headphones', 30) + '</i>' + avatar(partner, this.p, 50) + '</div>' : ''}
        <div class="m-pair">${btn(partner ? 'm-leave' : 'm-join', partner ? '退出一起听' : label, (partner ? '' : duo) + '<span>' + esc(label) + '</span>' + icon(partner ? 'X' : 'Headphones', 16), target || '')}${control('choose', '更换一起听的朋友', 'UsersRound', 18)}</div>
        ${recordStage(cover, playing)}
        <div class="m-info"><div><b>${esc(track?.title || '选一首歌吧')}</b><small${problem ? ' class="m-problem" role="status"' : ''}>${esc(this.subtitle())}</small></div>
        ${track ? control('share', '分享到微信', 'CornerUpRight', 23) : ''}</div>
        ${this.playbackRow()}
        <div class="m-controls">${control('mode', modeNames[mode], ['RefreshCw', 'RotateCcw', 'Shuffle'][mode], 20)}${control('prev', '上一首', 'Previous', 24)}${this.playButton()}${control('next', '下一首', 'Next', 24)}${control('queue', '播放列表', 'Queue', 21)}</div>
        ${partner && track && this.player.lastHeard ? btn('m-react', reply ? '查看共听消息' : '听听对方怎么说', icon('MessageCircle', 16) + '<span>' + esc(reaction) + '</span>', partner, 'm-react') : ''}
        ${recent ? btn('m-recent', '最近听过', icon('Headphones', 16) + '<span>最近听过 · ' + esc(recent.text) + '</span>' + icon('ChevronRight', 15), '', 'm-react') : ''}
        <div class="m-library">${btn('m-library', '搜歌与歌单', logos.music + '<span>搜歌与歌单</span>')}${btn('m-local', '本地音乐', icon('FileAudio', 19) + '本地音乐')}</div>
        ${extra}
        <input id="m-files" type="file" accept="audio/*,.mp3,.flac,.m4a,.wav,.ogg" multiple hidden>
        </main>`;
    }
    async request(action, body = {}) {
        const { sheetId, source, api } = this;
        try {
            if (source === 'local')
                return await api.request(action, body, () => sheetId === this.sheetId && api === this.api);
            if (source === 'public' || action === 'detail') return publicMusic(this.p.ctx(), action, body);
            return await this.serverRequest(action, body);
        } catch (err) {
            if (err.login && source === this.source && api === this.api) this.nick = '';
            throw err;
        }
    }
    async serverRequest(action, body = {}) {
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
            throw Object.assign(Error('登录已过期，请重新扫码'), { login: true });
        }
        const data = await response.json().catch(() => null);
        checkMusicStatus(data);
        if (!response.ok || !data) throw Error('网易云暂时无法连接，请稍后再试');
        return data;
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
    async load(title, action, args, done, checkServer = false) {
        const id = this.sheet(title, '<p class="m-note">正在连接…</p>');
        try {
            const data = checkServer ? await this.serverRequest('status') : await this.request(action, args);
            if (id === this.sheetId) done(data);
        } catch (err) {
            if (id !== this.sheetId) return;
            this.sheet(
                title,
                '<p class="m-note">' +
                    esc(err.message) +
                    '</p>' +
                    (err.login && !this.nick && this.source !== 'public'
                        ? row('qr', '重新扫码', 'UserRound')
                        : '') +
                    (err.missing
                        ? '<a class="m-row" target="_blank" rel="noopener noreferrer" href="' +
                          installURL +
                          '">查看组件安装说明</a>'
                        : '') +
                    row('sources', '账号与音乐来源', 'Settings') +
                    row('library', '返回曲库', 'ChevronLeft') +
                    row('local', '选择本地音乐', 'FileAudio'),
            );
        }
    }
    sources() {
        const option = (name, glyph, note) =>
            btn(
                'm-source',
                sources[name],
                icon(glyph, 20) +
                    '<span>' +
                    sources[name] +
                    '<small>' +
                    esc(note) +
                    '</small></span>' +
                    icon(this.source === name ? 'CircleCheck' : 'ChevronRight', 18),
                name,
                'm-song' + (this.source === name ? ' m-current' : ''),
            );
        this.sheet(
            '账号与音乐来源',
            option('public', 'Headphones', '免安装，搜歌、听公开曲目和歌单') +
                option('local', 'Smartphone', '连接本机网易云 API，支持扫码和我的歌单') +
                option('server', 'Settings', '使用已安装的咕叽音乐服务端组件') +
                (this.source === 'public'
                    ? ''
                    : this.nick
                      ? row('logout', '退出登录 · ' + this.nick, 'UserRound')
                      : row('qr', '扫码登录', 'UserRound')) +
                row('library', '返回曲库', 'ChevronLeft'),
        );
    }
    configureLocal() {
        const address = this.api?.address || this.p.prefs.musicAddress || defaultLocal;
        const command = termuxCommand(address, location.origin);
        this.sheet(
            '本机 API',
            '<div class="m-config"><label for="m-address">网易云 API 地址</label>' +
                '<input id="m-address" aria-label="网易云 API 地址" autocapitalize="none" spellcheck="false" type="url" value="' +
                esc(address) +
                '">' +
                '<small>仅连接这台设备上你信任的服务。只听公开歌曲可以直接用内置曲库。</small>' +
                '<div id="m-result" role="status"></div>' +
                row('connect', '连接并使用', 'Check') +
                '<details><summary>安卓 Termux 怎么启动？</summary>' +
                '<p>需要 Node.js 20 或更新版本。在 Termux 新开一个会话，运行以下命令并保持它运行。首次使用会通过 npm 下载第三方程序。端口被占用时，先修改上方地址的端口，再复制命令。</p>' +
                '<textarea id="m-command" placeholder="请先填写 http://127.0.0.1 和端口" readonly aria-label="Termux 启动命令">' +
                esc(command) +
                '</textarea>' +
                row('copyCommand', '复制启动命令', 'Copy') +
                '<p>如果一键启动器没有终端，可继续用内置曲库。粘贴地址本身不会启动服务。</p></details></div>' +
                row('sources', '返回音乐来源', 'ChevronLeft'),
        );
    }
    async connectLocal() {
        const id = this.sheetId;
        const field = this.v.$('#m-address'),
            message = this.v.$('#m-result'),
            button = this.v.$('[data-act="m-connect"]');
        if (!field || !message || button.disabled) return;
        field.disabled = button.disabled = true;
        message.textContent = '正在检测本机服务…';
        try {
            const api = new LocalMusic(field.value);
            const version = await api.test();
            if (id !== this.sheetId) return;
            const connection = this.api?.address === api.address ? this.api : api;
            const state = await connection.request('status');
            if (id !== this.sheetId) return;
            this.activate('local', state, connection);
            this.v.tip('已连接本机 API · ' + version);
        } catch (err) {
            if (id === this.sheetId) message.textContent = err.message;
        } finally {
            field.disabled = button.disabled = false;
        }
    }
    async copyCommand() {
        const field = this.v.$('#m-command');
        if (!field) return;
        if (!field.value) return this.v.tip('请先填写本机地址和端口');
        try {
            await navigator.clipboard.writeText(field.value);
            this.v.tip('已复制，请在 Termux 新会话中运行');
        } catch {
            field.focus();
            field.select();
            this.v.tip('请长按复制所选命令');
        }
    }
    activate(source, state = {}, api) {
        if (api !== this.api || source !== this.source) {
            if (this.player.track && !this.player.track.local) this.player.clear();
            this.api?.request('logout');
        }
        this.api = api;
        this.source = source;
        this.nick = state.loggedIn ? state.nickname : '';
        this.checked = true;
        this.p.setup({ musicSource: source, ...(api ? { musicAddress: api.address } : {}) });
        this.library();
    }
    selectSource(name) {
        if (name === 'local') return this.configureLocal();
        if (name === 'public') return this.activate('public');
        if (name === 'server')
            return this.load('酒馆组件', 'status', {}, (state) => this.activate('server', state), true);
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
                    '<p class="m-note">同一台手机可以保存二维码，再从扫一扫里选相册。请勿转发，用完请删除。</p>' +
                    '<p class="m-note">' +
                    (this.api
                        ? '登录由本机 API 处理，刷新页面后需重新扫码。'
                        : '登录由当前酒馆的音乐组件处理，请确认服务可信。') +
                    '</p>',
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
        const needsLogin = this.source === 'server' && !this.nick;
        this.sheet(
            this.nick ? this.nick + ' · 网易云音乐' : '搜歌与歌单',
            (needsLogin
                ? ''
                : '<div class="m-search"><input id="m-query" maxlength="1024" placeholder="歌名、歌手或网易云链接" aria-label="搜索歌曲或打开网易云链接" enterkeyhint="search">' +
                  control('search', '搜索', 'Search') +
                  '</div>' +
                  row('chart', '网易云热歌榜', 'AudioLines')) +
                (this.nick
                    ? row('lists', '我的歌单', 'Queue') + row('logout', '退出登录', 'UserRound')
                    : this.source !== 'public'
                      ? row('qr', '扫码登录 · 我的歌单', 'UserRound')
                      : '') +
                row('sources', '音乐来源 · ' + sources[this.source], 'Settings') +
                '<p class="m-note">' +
                (this.source === 'public'
                    ? '通过酒馆读取网易云公开曲库。扫码和个人歌单可在音乐来源中设置。'
                    : this.source === 'local'
                      ? '本机 API · ' + esc(this.api.address)
                      : '请仅在信任的酒馆上扫码。') +
                '</p>',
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
                        esc(t.artist || (t.local ? '本地音乐' : '网易云音乐')) +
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
                type === 'tracks' && args.mine ? 'lists' : 'library',
                type === 'tracks' && args.mine ? '返回歌单' : '返回曲库',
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
            case 'm-sources':
                return this.sources();
            case 'm-source':
                return this.selectSource(arg);
            case 'm-connect':
                return this.connectLocal();
            case 'm-copyCommand':
                return this.copyCommand();
            case 'm-chart':
                return this.browse('tracks', '网易云热歌榜', { id: '3778678' });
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
                if (item) return this.browse('tracks', item.title, { id: item.id, mine: true });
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
                try {
                    const { type, title, args } = musicQuery(v.$('#m-query').value);
                    return this.browse(type, title, args);
                } catch (err) {
                    return v.tip(err.message);
                }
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
                    return this.sheet(
                        '选择音乐',
                        row('library', '搜歌与歌单', 'Headphones') + row('local', '本地音乐', 'FileAudio'),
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
                this.sharing = player.track && musicShare(player.track);
                return v.tools.contacts('m-send');
            case 'm-send':
                if (p.pending) return v.tip('请先等对方回复');
                if (this.sharing && player.valid(arg) && p.stage(arg, this.sharing)) {
                    this.sharing = null;
                    this.target = arg;
                    v.go('chat', arg);
                }
        }
    }
}
