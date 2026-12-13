import { clean, uid } from './engine.js';

export function neteaseURL(src) {
    try {
        const url = new URL(src);
        return url.protocol === 'https:' &&
            !url.username &&
            !url.password &&
            !url.port &&
            /(^|\.)music\.(126\.net|127\.net|163\.com)$/.test(url.hostname)
            ? url.href
            : '';
    } catch {
        return '';
    }
}
export function songTitle(track) {
    const label = (s) =>
        clean(s, 100)
            .replace(/[\r\n<>]/g, ' ')
            .trim();
    return '《' + label(track.title) + '》' + (track.artist ? ' · ' + label(track.artist) : '');
}

// A single persistent audio element survives route changes and chat redraws.
// Object URLs, search results, credentials and signed media URLs never enter chat metadata.
export class Player {
    constructor(p, request, change, notify, audio = new Audio()) {
        this.p = p;
        this.reacted = new Set();
        p.musicRequestStarted = (id) => {
            if (id !== this.lastHeard) return;
            this.cancelReaction();
            this.reacted.add(this.songKey());
        };
        p.listening = (who, id) => {
            if (id && id !== this.lastHeard) return '';
            if (
                !this.partner ||
                !this.track ||
                !this.valid(this.partner) ||
                (who && who !== this.partner) ||
                !this.lastHeard ||
                !p.timeline.stream.some((x) => x.id === this.lastHeard)
            )
                return '';
            return (
                p.me +
                ' 和 ' +
                this.partner +
                ' 正在使用一起听，' +
                (this.playing ? '当前播放' : '已暂停') +
                JSON.stringify(songTitle(this.track)) +
                '。双方都能看见这首歌。仅提供了曲目信息，不臆造歌词或音频细节。'
            );
        };
        this.request = request;
        this.change = change;
        this.notify = notify;
        this.audio = audio;
        this.serial = 0;
        this.queue = [];
        this.index = -1;
        this.mode = 0;
        this.partner = '';
        this.audio.preload = 'metadata';
        this.audio.onplaying = () => {
            if (!this.track || this.audio.paused || this.loading || !p.current()) return;
            this.playing = true;
            this.heard();
            this.scheduleReaction();
            this.change();
        };
        this.audio.onpause = () => {
            if (this.playing && this.audio.paused) {
                this.playing = false;
                this.cancelReaction();
                this.change();
            }
        };
        this.audio.onended = () => {
            if (!this.track || !this.audio.ended || !p.current()) return;
            if (this.mode === 1 || this.queue.length === 1) {
                this.audio.currentTime = 0;
                this.start(this.serial);
            } else this.step(1);
        };
        this.audio.onerror = () => {
            if (this.audio.error && this.track && this.audio.getAttribute('src'))
                this.fail('暂时无法播放这首歌，试试下一首');
        };
    }
    get track() {
        return this.queue[this.index];
    }
    valid(who) {
        const p = this.p;
        return p.enabled && p.current() && !p.guest && p.contacts().includes(who);
    }
    // Commit the song only after a real playing event, once per listener/selection.
    heard() {
        if (!this.playing || !this.track || !this.valid(this.partner) || this.lastHeard) return;
        const p = this.p;
        const id = uid();
        p.record([
            {
                kind: 'music',
                id,
                owner: p.me,
                from: p.me,
                to: this.partner,
                time: p.time(),
                text: '一起听了' + songTitle(this.track) + (this.trial ? '（试听）' : ''),
            },
        ]);
        this.lastHeard = id;
    }
    songKey() {
        return JSON.stringify([this.partner, this.track?.id || this.track?.title, this.track?.artist]);
    }
    cancelReaction() {
        clearTimeout(this.reactionTimer);
        this.reactionTimer = undefined;
    }
    scheduleReaction(delay = 3500) {
        this.cancelReaction();
        const p = this.p,
            who = this.partner,
            id = this.lastHeard,
            serial = p.serial;
        if (!this.playing || !id || p.prefs.autoListen === false || this.reacted.has(this.songKey())) return;
        this.reactionTimer = setTimeout(() => {
            this.reactionTimer = undefined;
            if (
                p.serial !== serial ||
                p.prefs.autoListen === false ||
                !this.playing ||
                this.audio.paused ||
                !this.valid(who) ||
                !p.listening(who, id) ||
                this.reacted.has(this.songKey())
            )
                return;
            const c = p.ctx();
            if (
                p.pending ||
                p.generating ||
                p.writing ||
                (c.streamingProcessor && !c.streamingProcessor.isFinished)
            ) {
                this.scheduleReaction(1200);
                return;
            }
            void p.send(who, id, true);
        }, delay);
        this.reactionTimer?.unref?.();
    }
    join(who) {
        if (!this.valid(who)) return;
        if (this.partner !== who) this.lastHeard = '';
        this.partner = who;
        this.heard();
        this.scheduleReaction();
        this.change();
        return true;
    }
    leave() {
        this.cancelReaction();
        this.reacted.clear();
        this.partner = '';
        this.lastHeard = '';
        this.change();
    }
    sync() {
        if (
            this.partner &&
            (!this.valid(this.partner) ||
                (this.lastHeard && !this.p.timeline.stream.some((e) => e.id === this.lastHeard)))
        )
            this.leave();
    }
    release() {
        this.cancelReaction();
        this.serial++;
        this.loading = this.playing = this.trial = false;
        this.lastHeard = '';
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
    }
    clear() {
        this.release();
        for (const t of this.queue) if (t.local) URL.revokeObjectURL(t.local);
        this.queue = [];
        this.index = -1;
    }
    reset() {
        this.reacted.clear();
        this.clear();
        this.partner = '';
        this.mode = 0;
    }
    local(files) {
        const tracks = Array.from(files)
            .filter((f) => f.type.startsWith('audio/') || /\.(mp3|flac|oga|ogg|m4a|wav|aac|opus)$/i.test(f.name))
            .map((f) => ({
                title: clean(f.name.replace(/\.[^.]+$/, ''), 128) || '本地音乐',
                local: URL.createObjectURL(f),
            }));
        if (!tracks.length) return this.notify('请选择音频文件');
        return this.replace(tracks, 0);
    }
    replace(tracks, index) {
        if (!tracks[index]) return;
        this.clear();
        this.queue = tracks;
        return this.select(index);
    }
    step(d) {
        const n = this.queue.length;
        if (!n) return;
        if (this.mode === 2 && n > 1) d = 1 + Math.floor(Math.random() * (n - 1));
        return this.select((this.index + d + n) % n);
    }
    fail(msg) {
        this.release();
        this.change();
        this.notify(msg);
    }
    async select(index) {
        if (!this.queue[index]) return;
        this.release();
        this.index = index;
        const ticket = this.serial,
            t = this.track;
        this.loading = true;
        this.change();
        try {
            const result = t.local ? null : await this.request('url', { id: t.id });
            if (ticket !== this.serial) return;
            const url = t.local || neteaseURL(result?.url);
            if (!url) return this.fail('网易云暂未提供这首歌的播放权限');
            this.trial = !!result?.trial;
            this.audio.src = url;
            this.loading = false;
            await this.start(ticket);
        } catch (err) {
            if (ticket === this.serial) this.fail(err.message || '歌曲加载失败');
        }
    }
    async start(ticket) {
        try {
            await this.audio.play();
        } catch (err) {
            if (ticket !== this.serial || err.name === 'AbortError') return;
            if (err.name === 'NotAllowedError') {
                this.change();
                return this.notify('请轻点播放键开始听歌');
            }
            this.fail('无法播放，请换一首歌或重新加载');
        }
    }
    toggle() {
        if (!this.track || this.loading) return;
        if (!this.audio.getAttribute('src')) return this.select(this.index);
        if (this.audio.paused) return this.start(this.serial);
        this.audio.pause();
    }
}
