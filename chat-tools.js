import { replyTurn } from './reroll.js';
import { drawable } from './studio.js';
import { readShare, shareSource, shareNames } from './shares.js';
import { walletAction } from './wallet.js';
import { stickerAccept } from './sticker-files.js';
import {
    builtInSticker,
    customSticker,
    stickerSrc,
    uniqueName,
    catalog,
    restoreStickers,
} from './sticker-library.js';
import { openStickerImport, openStickerEditor } from './sticker-view.js';
import { openRules } from './rule-view.js';
import { openSites } from './studio-settings.js';
import { VoicePlayer, voiceOptions, openSpeech } from './voice.js';
import { albumAction, importPhotos } from './album-view.js';
import { photoViewer } from './photos.js';
import { openApi } from './api-view.js';
import { independent } from './api.js';
import { icon, btn, esc, avatar } from './art.js';
import { fileUrl, prepareImage, saveFile } from './attachments.js';
import { cash, card, packet, summary, preview, dollars, money, voiceWidth, transcriptKey, reactionIcons } from './messages.js';
import { stickerArt } from './stickers.js';

const option = (a, label, glyph, id = '', cl = '') => btn(a, label, icon(glyph, 22) + label, id, 'opt ' + cl);
const field = (hint, len = 160) =>
    '<textarea id="desc" maxlength="' +
    len +
    '" aria-label="' +
    esc(hint) +
    '" placeholder="' +
    esc(hint) +
    '"></textarea>';
const finish = (act, text = '加入待发', arg = '') => btn(act, text, text, arg, 'done');
const validClass = (x) => /^draft-\d+$/.test(x);
export class ChatTools {
    constructor(v) {
        this.v = v;
        this.p = v.p;
        this.cloudVoice = new VoicePlayer(v.p);
        v.transcripts = new Set();
        v.voiceDurations = new Map();
        this.epoch = 0;
        const root = v.root;
        const file = document.createElement('input');
        file.type = 'file';
        file.hidden = true;
        file.id = 'choose-file';
        root.appendChild(file);
        this.file = file;
        file.onchange = () => {
            const files = [...file.files];
            file.value = '';
            if (
                !files.length ||
                this.p.serial !== this.fileSerial ||
                this.fileRoom !== v.who ||
                this.epoch !== this.fileEpoch
            )
                return;
            if (this.mode === 'sticker') openStickerImport(this, files);
            else if (this.mode === 'album') importPhotos(this, files);
            else this.load(files[0], this.mode);
        };
        this.press();
        root.addEventListener('paste', (ev) => {
            if (ev.target.id !== 'draft' || this.p.guest) return;
            const img = [...ev.clipboardData.files].find((f) => f.type.startsWith('image/'));
            if (img) {
                ev.preventDefault();
                this.load(img, 'photo');
            }
        });
        root.addEventListener('keydown', (ev) => {
            if (!ev.isComposing && ev.target.id === 'draft' && (ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
                ev.preventDefault();
                v.act('send', '');
            }
            const { msg, postArt } = ev.target.dataset || {};
            if ((msg || postArt) && ['Enter', ' '].includes(ev.key)) {
                ev.preventDefault();
                if (postArt) this.postArtMenu(postArt);
                else this.menu(msg);
            }
        });
        root.addEventListener(
            'error',
            (e) => {
                if (e.target.tagName === 'IMG') e.target.alt = '图片不可用';
            },
            true,
        );
        const lifetime = v.story ? { signal: v.story.signal } : undefined;
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.stopPlayback();
                this.endRecording();
            }
        }, lifetime);
        window.addEventListener('pagehide', () => this.reset(), lifetime);
    }
    get who() {
        return this.v.who;
    }
    get d() {
        return this.p.draft(this.who);
    }
    msg(id) {
        if (['wallet', 'bills', 'wechatPay'].includes(this.v.route)) {
            const payment = this.p.timeline.chatPayments.get(id);
            if (!this.p.guest && payment?.owner === this.p.me) return payment;
            return;
        }
        if (validClass(id)) {
            const a = this.d.queue[Number(id.slice(6))];
            return a && { ...(typeof a === 'string' ? { text: a } : a), from: this.p.owner };
        }
        return this.p.history(this.who).find((e) => e.id === id && !e.recalled);
    }
    press() {
        const v = this.v,
            root = v.root;
        let start,
            menuOpened = false;
        // Android can retarget the synthetic tap after a long press to the new
        // backdrop (or even a menu item). Consume only that touch sequence.
        root.addEventListener(
            'touchend',
            (e) => {
                if (menuOpened && e.cancelable) e.preventDefault();
                menuOpened = false;
            },
            { capture: true, passive: false },
        );
        const pick = (e) =>
            e.target.closest('[data-msg],[data-post-art],[data-act="ownSticker"],[data-act="sticker"]');
        const show = (node) => {
            if (this.p.guest || !v.sheet.hidden) return;
            menuOpened = true;
            if (node.dataset.msg) this.menu(node.dataset.msg);
            else if (node.dataset.postArt) this.postArtMenu(node.dataset.postArt);
            else openStickerEditor(this, node.dataset.arg, node.dataset.act === 'sticker');
        };
        root.addEventListener('contextmenu', (e) => {
            const node = pick(e);
            if (!node || this.p.guest) return;
            e.preventDefault();
            clearTimeout(this.hold);
            show(node);
        });
        root.addEventListener('pointerdown', (e) => {
            menuOpened = false;
            const node = pick(e);
            if (!node || this.p.guest || e.button !== 0) return;
            start = [e.clientX, e.clientY];
            clearTimeout(this.hold);
            this.hold = setTimeout(() => {
                if (node.isConnected) show(node);
            }, 475);
        });
        root.addEventListener('pointermove', (e) => {
            if (start && Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 10) clearTimeout(this.hold);
        });
        for (const name of ['pointerup', 'pointercancel', 'dragstart'])
            root.addEventListener(name, () => {
                start = null;
                clearTimeout(this.hold);
            });
        root.addEventListener(
            'click',
            (e) => {
                if (e.target !== this.file && !v.sheet.hidden && !v.sheet.contains(e.target)) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                }
            },
            true,
        );
    }
    reset() {
        this.stopPlayback();
        this.cleanup();
        clearTimeout(this.hold);
        this.v.panel = '';
        this.v.transcripts.clear();
        this.v.voiceDurations.clear();
        this.v.cursor = undefined;
    }
    cleanup() {
        this.cancelStickers?.();
        this.cancelStickers = null;
        this.cancelVoice?.();
        this.cancelVoice = null;
        this.cancelApi?.();
        this.cancelApi = null;
        this.epoch++;
        this.albumProgress = '';
        clearInterval(this.ticker);
        this.endRecording(true);
        const audio = this.v.sheet.querySelector('audio');
        audio?.pause();
        if (this.temp) URL.revokeObjectURL(this.temp);
        this.temp = '';
        this.media = null;
    }
    sheet(title, html, cls = '') {
        const v = this.v;
        v.dismiss();
        v.sheet.hidden = false;
        v.sheet.innerHTML =
            '<div class="card-sheet ' +
            cls +
            '"><header>' +
            btn('cancel', '关闭', icon('X', 21)) +
            '<strong>' +
            esc(title) +
            '</strong><span></span></header><div class="sheetbody">' +
            html +
            '</div></div>';
    }
    stage(item, who = this.who) {
        if (!item || this.p.pending) return this.v.tip('请先等这次回复完成');
        if (!this.p.enabled || this.p.guest) return;
        this.v.panel = '';
        if (this.p.stage(who, item)) this.v.dismiss();
    }
    choose(mode) {
        if (this.p.guest) return;
        this.mode = mode;
        this.fileSerial = this.p.serial;
        this.fileRoom = this.who;
        this.fileEpoch = this.epoch;
        const f = this.file;
        f.multiple = mode === 'sticker' || mode === 'album';
        f.accept = mode === 'sticker' ? stickerAccept : mode === 'sound' ? 'audio/*' : 'image/*';
        if (mode === 'camera') f.setAttribute('capture', 'environment');
        else f.removeAttribute('capture');
        f.click();
    }
    async load(file, mode) {
        const stamp = this.epoch,
            v = this.v;
        try {
            if (mode === 'camera') mode = 'photo';
            if (file.size > 16 * 1024 * 1024) throw Error('请选择更小的文件');
            const sound = mode === 'sound';
            const blob = sound ? file : await prepareImage(file, mode);
            if (stamp !== this.epoch || v.device.hidden || this.p.guest) return;
            if (sound) {
                this.voice(file);
                return;
            }
            const label = {
                avatar: '更换头像',
                photo: '发送图片',
            }[mode];
            const noVision = mode === 'photo' && !independent(this.p) && this.p.canSendImage?.() === false;
            const form =
                mode === 'photo'
                    ? field('图片说明，供角色和后续剧情参考') +
                      (noVision
                          ? '<p class="hint">当前仅发送说明。看图需要视觉模型，且酒馆须开启媒体内联。</p>'
                          : '<label class="vision"><input type="checkbox" id="vision"> 同时将图片发给模型</label><p class="hint">需要视觉模型。默认只发送说明。</p>')
                    : '';
            this.sheet(
                label,
                '<img class="sample ' +
                    mode +
                    '" alt="预览">' +
                    form +
                    finish('storeFile', mode === 'photo' ? '加入待发' : '保存', mode),
            );
            this.temp = URL.createObjectURL(blob);
            this.media = blob;
            v.$('.sample').src = this.temp;
        } catch (e) {
            if (stamp === this.epoch) v.tip(e.message);
        }
    }
    async store(mode, b) {
        const v = this.v,
            p = this.p;
        if (p.guest || !p.enabled || !p.current() || b.disabled) return;
        const note = v.$('#desc')?.value.trim() || '';
        const vision = mode === 'photo' && !!v.$('#vision')?.checked;
        const voice = mode === 'sound';
        if (voice && !note && !this.media) return v.tip('请先录音或输入语音内容');
        if (this.recorder) return v.tip('请先结束录音');
        const duration = v.$('audio')?.duration;
        if (voice && this.media && !this.length && (!Number.isFinite(duration) || duration <= 0))
            return v.tip('请先试听，确认音频可以播放且时长有效');
        if (voice && Number.isFinite(duration) && duration > 60.5) return v.tip('语音请控制在 60 秒内');
        const epoch = this.epoch,
            serial = p.serial;
        b.disabled = true;
        b.textContent = '保存中…';
        try {
            const src = this.media ? await saveFile(p, this.media) : '';
            if (epoch !== this.epoch || serial !== p.serial || !p.current()) return;
            if (mode === 'avatar') {
                p.profile(this.person, true).avatar = src;
            } else {
                const item = card(
                    voice ? 'voice' : 'photo',
                    note,
                    src,
                    voice ? this.length || (Number.isFinite(duration) ? duration : 0) : 0,
                );
                if (mode === 'photo') item.vision = vision;
                this.stage(item);
                return;
            }
            p.save();
            v.dismiss();
            p.notify('wechat');
        } catch (err) {
            if (this.epoch === epoch) v.tip(err.message || '保存失败');
        } finally {
            b.disabled = false;
            b.textContent = ['sound', 'photo'].includes(mode) ? '加入待发' : '保存';
        }
    }
    postArtMenu(id) {
        const post = this.photoItem(id);
        if (!this.p.guest && post?.kind === 'post' && drawable(post, this.p))
            this.sheet('配图', option('preview', '用画室生成配图', 'ImagePlus', id));
    }
    menu(id) {
        const v = this.v,
            p = this.p,
            e = this.msg(id);
        if (!e || p.guest) return;
        const transcript =
            e.format === 'voice' && e.note
                ? option(
                      'transcript',
                      v.transcripts.has(transcriptKey(v, id)) ? '收起文字' : '转文字',
                      'MessageSquareText',
                      id,
                  )
                : '';
        if (validClass(id))
            return this.sheet(
                '待发消息',
                transcript +
                    (e.format ? '' : option('editDraft', '编辑', 'PenLine', id)) +
                    option('removeDraft', '移出待发区', 'Trash2', id, 'danger'),
            );
        const fav = p.db.stars.includes(id);
        const active = p.canMessage(this.who);
        let choices =
            (active ? option('quote', '引用', 'MessageSquareQuote', id) : '') +
            option('copy', '复制', 'Copy', id) +
            option('star', fav ? '取消收藏' : '收藏', 'Star', id);
        if (!cash(e)) choices += option('forward', '转发', 'CornerUpRight', id);
        choices += transcript;
        if (v.route === 'chat' && e.from === this.who && replyTurn(p, this.who, id))
            choices += option('reroll', '整轮重roll', 'RefreshCw', id);
        if (stickerSrc(e)) choices += option('saveSticker', '存为表情', 'Sticker', id);
        if (active && e.from === p.me && !cash(e)) choices += option('recall', '撤回', 'Undo2', id, 'danger');
        if (e.from === p.me || e.to === p.me) choices += option('deleteMessage', '删除', 'Trash2', id, 'danger');
        this.sheet(
            '消息操作',
            (active ? '<div class="reactbar">' +
                reactionIcons
                    .map((x) => btn('react', x, x, x, e.reaction === x ? 'chosen' : ''))
                    .join('') +
                '</div>' : '') + '<div class="optgrid">' +
                choices +
                '</div>',
        );
        this.target = id;
    }
    payments(id) {
        const item = this.msg(id);
        if (!cash(item)) return;
        const e = this.v.story?.payment(item) || item;
        const red = e.format === 'red',
            own = e.from === this.p.owner;
        const state = validClass(id)
            ? '待发送'
            : e.receipt === 'accept'
              ? red ? '已领取' : own ? '对方已收款' : '已收款'
              : e.receipt
                ? '已退回'
                : own
                  ? '等待对方领取'
                  : '等待领取';
        const can = !this.p.guest && !own && !e.receipt && this.p.canMessage(e.from);
        const amount =
            red && can ? btn('accept', '拆红包', '開', id, 'open-red') : '<h2>¥ ' + dollars(e.cents) + '</h2>';
        this.sheet(
            red ? '微信红包' : '微信转账',
            '<div class="cashpanel">' +
                avatar(e.from, this.p, 52) +
                '<b>' +
                (own && e.to ? (red ? '发红包给 ' : '转账给 ') + esc(e.to) : esc(e.from) + (red ? ' 的红包' : ' 的转账')) +
                '</b><p>' +
                esc(e.note) +
                '</p>' +
                amount +
                (!validClass(id) && e.time ? '<small>发送时间 ' + esc(e.time) + '</small>' : '') +
                (can && !red ? finish('accept', '确认收款', id) : '') +
                (can ? btn('refund', '退回给对方', '退回给对方', id, 'refund') : '<div>' + state + '</div>') +
                (['wallet', 'bills', 'wechatPay'].includes(this.v.route) && this.p.timeline.messages.has(id)
                    ? btn('locate', '查看聊天记录', '查看聊天记录', id, 'wallet-locate')
                    : '') +
                '</div>',
            red ? 'redsheet' : '',
        );
    }
    paymentForm(kind) {
        const red = kind === 'red';
        this.sheet(
            red ? '发红包' : '转账',
            '<div class="payto">' +
                avatar(this.who, this.p, 52) +
                '<b>' +
                esc(this.who) +
                '</b></div>' +
                '<label class="amount">金额 <span>¥</span><input aria-label="金额" id="money" inputmode="decimal" placeholder="0.00" maxlength="11"></label>' +
                field(red ? '恭喜发财，大吉大利' : '添加转账说明', 80) +
                finish('packMoney', red ? '塞钱进红包' : '加入待发', kind),
            red ? 'reddraft' : '',
        );
    }
    contacts(action) {
        const contacts = this.p.contacts();
        if (!contacts.length) return this.v.tip('暂无可以选择的微信好友');
        this.sheet(
            '选择联系人',
            contacts.map((name) => btn(action, name, avatar(name, this.p, 38) + esc(name), name, 'person'))
                .join(''),
        );
    }
    avatar(name) {
        if (this.p.guest) return;
        this.person = name;
        this.sheet(
            name === this.p.me ? '我的头像' : name + ' 的头像',
            '<div class="largeav">' +
                avatar(name, this.p, 116) +
                '</div>' +
                option('albumAvatar', '从相册选择', 'Image') +
                option('uploadAvatar', '从本机上传', 'ImagePlus') +
                option('defaultAvatar', name === this.p.me ? '恢复酒馆用户头像' : '恢复默认头像', 'RotateCcw') +
                (name === this.who && this.p.canMessage(name) && ['chat', 'profileMoments'].includes(this.v.route)
                    ? option('pat', '拍一拍', 'Hand')
                    : '') +
                '<p class="hint">自定义头像只在这段聊天的小手机里生效。</p>',
        );
    }
    photoItem(id) {
        if (['moments', 'profileMoments'].includes(this.v.route)) {
            const item = this.p.timeline.moments.get(id);
            if (
                item &&
                item.owner === this.p.owner &&
                (this.v.route === 'moments' || item.from === this.v.momentName)
            )
                return item;
            return;
        }
        const entry = this.p.timeline.appItems.get(id);
        return entry?.app === this.v.route && entry.owner === this.p.owner ? entry : this.msg(id);
    }
    viewMedia(id, start = true) {
        const e = this.photoItem(id);
        if (!e) return this.v.dismiss();
        const src = stickerSrc(e);
        if (e.format === 'photo' || e.app || e.kind === 'moment' || (e.format === 'sticker' && src)) {
            photoViewer(this, e, id);
            if (start && !src && !this.p.guest && e.note && !this.p.studio.jobs.has(id)) this.p.studio.draw(id);
            return;
        }
        this.sheet(
            { place: '剧情位置', contact: '个人名片', sticker: '表情包' }[e.format] || '消息',
            (e.format === 'sticker' ? stickerArt(e.builtin || e.note || '咕叽') : '') +
                '<p class="mediaNote">' +
                esc(e.note) +
                '</p>' +
                (e.format === 'contact' && !this.p.guest ? finish('addCard', '添加到通讯录', e.note) : ''),
        );
    }
    jump(id) {
        const v = this.v;
        const moved = v.logWindow?.reveal(id);
        const el = [...v.root.querySelectorAll('[data-mid]')].find((x) => x.dataset.mid === id);
        if (!el) return v.tip('当前分支找不到这条消息');
        const main = el.closest('.dialogue');
        // A smooth scroll across many unloaded photos would request every
        // intermediate screen and shift the target as image heights resolve.
        const anchor = main?.querySelector('img[data-chat-src]') ? el : null;
        main?.dispatchEvent(new CustomEvent('jjjump', { detail: anchor }));
        v.centerMessage(el, anchor || moved ? 'instant' : 'smooth');
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 1600);
    }
    async copy(id) {
        const e = this.msg(id);
        const t = ['red', 'photo'].includes(e?.format) ? preview(e, this.p.owner) : summary(e);
        if (!t) return;
        try {
            await navigator.clipboard.writeText(t);
            this.v.tip('已复制');
            this.v.dismiss();
        } catch {
            this.sheet('长按复制', field('消息内容', 2200));
            const el = this.v.$('#desc');
            el.value = t;
            el.select();
        }
    }
    voice(file = null, seconds = 0) {
        const v = this.v;
        this.stopPlayback();
        const msg = v.$('#desc')?.value || '';
        const supported = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
        this.sheet(
            '语音消息',
            (file ? '<audio controls preload="metadata"></audio>' : '') +
                '<div class="audiochoice">' +
                (supported ? option('record', file ? '重新录制' : '开始录音', 'Mic') : '') +
                option('uploadAudio', '选择音频', 'FileAudio') +
                '</div>' +
                (supported
                    ? ''
                    : '<p class="hint">当前页面无法使用麦克风。可选音频文件，或用下方文字发送语音。</p>') +
                field('输入语音内容', 500) +
                '<p class="hint">最长 60 秒。角色只会读到这里填写的文字。没有录音时可用设备朗读。</p>' +
                finish('storeFile', '加入待发', 'sound'),
        );
        this.media = file;
        this.length = seconds;
        if (file) {
            this.temp = URL.createObjectURL(file);
            v.$('audio').src = this.temp;
        }
        v.$('#desc').value = msg;
    }
    async record(b) {
        const v = this.v,
            epoch = this.epoch;
        this.stopPlayback();
        v.$('audio')?.pause();
        if (this.recorder) {
            this.endRecording();
            return;
        }
        let stream;
        b.disabled = true;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (epoch !== this.epoch || v.device.hidden || document.hidden) {
                stream.getTracks().forEach((t) => t.stop());
                return;
            }
            const rec = new MediaRecorder(stream),
                data = [],
                start = Date.now();
            this.recorder = rec;
            rec.ondataavailable = (e) => {
                if (e.data.size) data.push(e.data);
            };
            rec.onstop = () => {
                stream.getTracks().forEach((t) => t.stop());
                if (epoch !== this.epoch) return;
                clearInterval(this.ticker);
                this.recorder = null;
                if (!data.length) {
                    this.voice();
                    return v.tip('未录到声音，请重试');
                }
                this.voice(
                    new Blob(data, { type: rec.mimeType || data[0].type }),
                    Math.max(1, Math.min(60, Math.round((Date.now() - start) / 1000))),
                );
            };
            rec.onerror = () => {
                this.endRecording();
                v.tip('录音中断');
            };
            rec.start();
            b.disabled = false;
            b.classList.add('danger');
            const tick = () => {
                const n = Math.floor((Date.now() - start) / 1000);
                b.innerHTML = icon('CircleStop', 22) + '结束 ' + n + '″';
                if (n >= 60) this.endRecording();
            };
            this.ticker = setInterval(tick, 250);
            tick();
        } catch {
            stream?.getTracks().forEach((t) => t.stop());
            b.disabled = false;
            this.recorder = null;
            if (epoch === this.epoch) v.tip('无法录音，可改选音频或输入文字');
        }
    }
    endRecording(discard = false) {
        clearInterval(this.ticker);
        const r = this.recorder;
        if (!r) return;
        if (discard) r.onstop = null;
        if (r.state !== 'inactive') r.stop();
        r.stream.getTracks().forEach((t) => t.stop());
        this.recorder = null;
    }
    stopPlayback() {
        this.cloudVoice.cancel();
        this.speechToken = null;
        this.playing?.classList.remove('synthesizing', 'playing', 'starting');
        if (this.player) {
            this.player.onplaying =
                this.player.onended =
                this.player.onerror =
                this.player.onloadedmetadata =
                    null;
            this.player.pause();
        }
        if (this.tts) {
            this.tts.onstart = this.tts.onend = this.tts.onerror = null;
            window.speechSynthesis?.cancel();
        }
        this.player = null;
        this.tts = null;
        this.playing = null;
    }
    // A chat repaint (e.g. switching to text) replaces the playing button.
    reconnectPlayback() {
        const old = this.playing;
        if (!old || old.isConnected) return;
        const next = [...this.v.page.querySelectorAll('.voice')].find((b) => b.dataset.arg === old.dataset.arg);
        if (!next) return this.stopPlayback();
        next.className = old.className;
        next.querySelector('span').textContent = old.querySelector('span').textContent;
        this.playing = next;
    }
    async play(id, b) {
        const e = this.msg(id);
        if (!e || e.format !== 'voice') return;
        const stop = this.playing?.dataset.arg === id;
        this.stopPlayback();
        if (stop) return;
        const v = this.v;
        const token = (this.speechToken = Symbol());
        const active = () => this.speechToken === token;
        let src = fileUrl(e.media, true);
        const fail = () => {
            if (!active()) return;
            this.stopPlayback();
            if (!e.note) return v.tip('无法播放这条录音');
            v.tip('无法播放，长按语音条可转文字');
        };
        this.playing = b;
        b.classList.add('starting');
        const heard = () => {
            if (!active()) return;
            const button = this.playing;
            button.classList.remove('starting');
            button.classList.add('playing');
            if (e.to === this.p.me && !this.msg(id)?.played && this.p.change(this.who, id, 'listen')) {
                button.querySelector('.unplayed')?.remove();
                button.setAttribute('aria-label', button.getAttribute('aria-label').replace('未听，', ''));
            }
        };
        const opts =
            !src &&
            e.from !== this.p.me &&
            !this.p.guest &&
            e.to === this.p.me &&
            e.note &&
            voiceOptions(this.p, e.from);
        if (opts) {
            try {
                src = await this.cloudVoice.get(e, opts, () => {
                    if (active()) this.playing?.classList.add('synthesizing');
                });
                if (!active()) return;
                if (!this.msg(id) || !this.playing.isConnected) return this.stopPlayback();
            } catch (error) {
                if (!active()) return;
                this.stopPlayback();
                v.tip(error.message);
                return;
            } finally {
                if (active()) this.playing.classList.remove('synthesizing');
            }
        }
        if (src) {
            const player = (this.player = new Audio(src));
            player.onplaying = heard;
            player.onloadedmetadata = () => {
                if (!Number.isFinite(player.duration) || this.player !== player) return;
                const seconds = Math.max(1, Math.round(player.duration));
                if (!validClass(id)) v.voiceDurations.set(id, seconds);
                this.playing.querySelector('span').textContent = seconds + '″';
                this.playing.parentElement?.style.setProperty('--voice-size', voiceWidth(seconds));
                this.playing.setAttribute('aria-label', '播放语音 ' + seconds + ' 秒');
            };
            player.onended = () => this.stopPlayback();
            player.onerror = () => {
                if (active() && opts) this.p.voiceCache.remove(e, src);
                fail();
            };
            player.play().catch((error) => {
                if (error.name === 'NotAllowedError' && opts && active()) {
                    this.stopPlayback();
                    v.tip('音频已就绪，请再点一次播放');
                } else fail();
            });
        } else if (e.note && window.speechSynthesis && window.SpeechSynthesisUtterance) {
            const t = (this.tts = new SpeechSynthesisUtterance(e.note));
            t.lang = 'zh-CN';
            t.rate = 1;
            const pinned = this.p.profile(e.from).voicePreset;
            const available = window.speechSynthesis.getVoices().filter((x) => x.localService);
            const local =
                (pinned?.provider === 'local' && available.find((x) => x.voiceURI === pinned.voice)) ||
                available.find((x) => x.lang.startsWith('zh'));
            if (local) t.voice = local;
            t.onstart = heard;
            t.onend = () => this.stopPlayback();
            t.onerror = fail;
            window.speechSynthesis.speak(t);
        } else {
            fail();
            return;
        }
    }
    act(a, id, b) {
        if (a.startsWith('album-')) {
            albumAction(this, a, id);
            return true;
        }
        if (a.startsWith('wallet-')) {
            walletAction(this, a, id);
            return true;
        }
        const v = this.v,
            p = this.p,
            w = this.who;
        switch (a) {
            case 'sites':
                openSites(this);
                break;
            case 'contactSpeech':
                openSpeech(this, w);
                break;
            case 'speech':
                openSpeech(this);
                break;
            case 'onlineRules':
                openRules(this);
                break;
            case 'api':
                openApi(this);
                break;
            case 'plus':
            case 'faces':
                v.panel = (a === 'faces' && v.panel && v.panel !== 'plus') || v.panel === a ? '' : a;
                v.paint();
                break;
            case 'tab':
                v.panel = id;
                v.paint();
                break;
            case 'sticker':
                this.stage(builtInSticker(p, id));
                break;
            case 'ownSticker':
                if (p.prefs.stickers[+id]) this.stage({ ...p.prefs.stickers[+id] });
                break;
            case 'restoreStickers':
                restoreStickers(p);
                p.notify('stickers');
                break;
            case 'uploadSticker':
                this.choose('sticker');
                break;
            case 'photo':
            case 'camera':
                this.choose(a);
                break;
            case 'storeFile':
                this.store(id, b);
                break;
            case 'openShare': {
                const msg = this.msg(id);
                const share = readShare(msg, p.world);
                if (!share || p.guest) break;
                if (share.app === 'music') {
                    v.music.openShare(share);
                    break;
                }
                const entry = shareSource(p.world, share);
                if (!entry || !p.timeline.currentIds.has(entry.id)) {
                    this.sheet(
                        shareNames[share.app],
                        '<p class="share-copy">' +
                            esc(msg.text) +
                            '</p><p class="hint">当前应用页面已更新。</p>',
                    );
                    break;
                }
                v.go(share.app, entry.id);
                break;
            }
            case 'play':
                this.play(id, b);
                break;
            case 'audio':
                this.voice();
                break;
            case 'record':
                this.record(b);
                break;
            case 'uploadAudio':
                this.choose('sound');
                break;
            case 'avatar':
                this.avatar(id);
                break;
            case 'uploadAvatar':
                this.choose('avatar');
                break;
            case 'defaultAvatar':
                delete p.profile(this.person, true).avatar;
                p.save();
                v.dismiss();
                p.notify('wechat');
                break;
            case 'albumAvatar':
                if (!p.guest) v.go('album', { kind: 'avatar', who: this.person });
                break;
            case 'momentCover':
                if (!p.guest) v.go('album', { kind: 'momentCover', who: id });
                break;
            case 'bg':
                if (!p.guest) v.go('album', { kind: 'background', who: w });
                break;
            case 'groupBg':
                if (!p.guest) v.go('album', { kind: 'groupBackground', who: v.group });
                break;
            case 'reroll':
                if (v.route !== 'chat' || p.guest) break;
                v.dismiss();
                v.panel = '';
                v.paint(true);
                p.reroll(w, id);
                break;
            case 'pat':
                if (v.route === 'profileMoments') v.go('chat', w);
                this.stage(card('pat', '拍了拍' + w));
                break;
            case 'place':
                this.sheet('发送剧情位置', field('地点名称，不使用真实定位', 52) + finish('sendPlace'));
                break;
            case 'sendPlace': {
                const name = v.$('#desc').value.trim();
                if (!name) return v.tip('请输入剧情中的位置');
                this.stage(card('place', name));
                break;
            }
            case 'contact':
                this.contacts('share');
                break;
            case 'share':
                this.stage(card('contact', id));
                break;
            case 'addCard':
                if (v.contactAction(id)) break;
                if (p.addContact(id)) v.tip('已添加到通讯录');
                v.dismiss();
                break;
            case 'drawPhoto':
                if (this.photoItem(id)) p.studio.draw(id);
                break;
            case 'photoStar':
                p.toggleStar(w, id);
                this.viewMedia(id, false);
                break;
            case 'preview':
                this.viewMedia(id);
                break;
            case 'transfer':
            case 'red':
                this.paymentForm(a);
                break;
            case 'packMoney': {
                const item = packet(id, money(v.$('#money').value), v.$('#desc').value);
                if (!item) return v.tip('请输入大于零的金额，最多保留两位小数');
                this.stage(item);
                break;
            }
            case 'payment':
                this.payments(id);
                break;
            case 'accept':
            case 'refund': {
                if (!p.change(this.msg(id)?.from, id, a)) return v.tip('当前无法操作，请检查收取状态');
                this.payments(id);
                break;
            }
            case 'star':
                p.toggleStar(w, id);
                v.dismiss();
                v.tip(p.db.stars.includes(id) ? '已收藏' : '已取消收藏');
                break;
            case 'saveSticker': {
                const e = this.msg(id);
                if (!e) return v.dismiss();
                const src = stickerSrc(e);
                if (!src) return v.dismiss();
                if (!p.prefs.stickers.some((x) => stickerSrc(x) === src)) {
                    const name = uniqueName(
                        e.format === 'photo' ? '微信图片' : e.note || '自定义表情',
                        catalog(p),
                    );
                    p.setup({ stickers: [...p.prefs.stickers, customSticker(name, e.meaning, src)] });
                    p.notify('stickers');
                }
                v.dismiss();
                v.tip('已存入我的表情');
                break;
            }
            case 'quote':
                if (!p.canMessage(w) || !this.msg(id)) return v.dismiss();
                this.d.quote = id;
                p.save();
                v.panel = '';
                v.dismiss();
                p.notify('draft', w);
                break;
            case 'unquote':
                delete this.d.quote;
                p.save();
                p.notify('draft', w);
                break;
            case 'transcript': {
                const key = transcriptKey(v, id);
                if (!key) return v.dismiss();
                if (v.transcripts.has(key)) v.transcripts.delete(key);
                else v.transcripts.add(key);
                v.dismiss();
                v.paint(true);
                break;
            }
            case 'react':
                if (!p.change(w, this.target, 'react', this.msg(this.target)?.reaction === id ? '' : id))
                    v.tip('请稍后重试');
                v.dismiss();
                break;
            case 'copy':
                this.copy(id);
                break;
            case 'forward':
                this.target = id;
                this.contacts('sendTo');
                break;
            case 'sendTo': {
                const src = this.msg(this.target);
                if (!src || cash(src)) return v.dismiss();
                const { text, format, media, note, seconds } = src;
                const share = readShare(src, p.world);
                // Forward the actual sticker associated with this message.
                // The current library may have renamed or replaced it.
                const sticker = format === 'sticker' && customSticker(note, src.meaning, stickerSrc(src));
                if (sticker && src.builtin) sticker.builtin = src.builtin;
                const item = share ? { text, format: 'share', share: { ...share } }
                    : sticker || (format ? { text, format, media, note, seconds } : { text });
                if (item.format) item.forwarded = true;
                if (p.stage(id, item)) {
                    v.openThread(id);
                    v.tip('已加入待发，确认后转发');
                }
                break;
            }
            case 'deleteMessage':
                this.sheet('删除这条消息？', finish('confirmDeleteMessage', '删除', id));
                break;
            case 'confirmDeleteMessage':
                if (!p.deleteMessage(w, id)) return v.tip(p.pending ? '正在等待回复' : '消息已不在当前聊天');
                this.stopPlayback();
                v.transcripts.delete(id);
                v.voiceDurations.delete(id);
                v.dismiss();
                break;
            case 'recall':
                this.sheet(
                    '撤回这条消息？',
                    '<p class="hint">消息将从后续手机记录中撤回。已经发生的对话和正文不会被改写。</p>' +
                        finish('doRecall', '确认撤回', id),
                );
                break;
            case 'doRecall':
                if (!p.change(w, id, 'recall')) return v.tip('现在无法撤回');
                this.stopPlayback();
                v.dismiss();
                break;
            case 'editDraft': {
                if (p.pending) return v.tip('正在发送');
                if (!validClass(id) || !this.msg(id) || this.msg(id).format) return v.dismiss();
                v.dismiss();
                p.unstage(w, Number(id.slice(6)));
                break;
            }
            case 'removeDraft': {
                if (p.pending) return v.tip('正在发送');
                const n = Number(id.slice(6));
                if (this.d.editAt > n) this.d.editAt--;
                this.d.queue.splice(n, 1);
                if (!this.d.queue.length) delete this.d.withStory;
                p.save();
                v.dismiss();
                p.notify('draft', w);
                break;
            }
            case 'jump':
                this.jump(id);
                break;
            case 'locate': {
                const e = p.timeline.messages.get(id);
                if (!e || e.owner !== p.owner) return;
                const walletRoute = ['wallet', 'bills', 'wechatPay'].includes(v.route);
                const who = e.from === p.owner ? e.to : e.from;
                if (walletRoute) v.go('chat', who);
                else v.openThread(who);
                this.jump(id);
                break;
            }
            default:
                return false;
        }
        return true;
    }
}
