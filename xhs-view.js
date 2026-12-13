import { avatar, btn, esc, icon } from './art.js';
import { fileUrl, prepareImage, saveFile } from './attachments.js';
import { formatCount } from './social.js';
import { noteCover, richText } from './social-view.js';

function dislike(ui, id, isPost = false) {
    if (ui.p.guest) return '';
    const active = ui.dislikes.has(id);
    const name = active ? '撤销不喜欢' : '不喜欢';
    return btn(
        'w-dislike',
        name,
        icon('Unhappy', isPost ? 14 : 16, 1.6) + (isPost ? (active ? '已标记' : '不喜欢') : ''),
        id,
        'note-dislike' + (active ? ' selected' : ''),
    );
}

// A reply to another reply stays in its root thread. Work on copies so that
// sorting the display never changes the order sent with the next conversation.
function threads(rows, sort) {
    const roots = [],
        index = new Map();
    for (const row of rows) {
        const thread = index.get(row.parent);
        if (thread) thread.children.push(row);
        else roots.push({ row, children: [] });
        index.set(row.id, thread || roots.at(-1));
    }
    if (sort === '最新') roots.reverse();
    if (sort === '最热') {
        const score = ({ row }) => (row.likes || 0) + Number(!!row.liked);
        roots.sort((a, b) => score(b) - score(a));
    }
    return roots;
}
function attachmentText(text, photo, audio) {
    if (photo) return text.replace(/^\[图片\]\s*/, '');
    if (audio) return text.replace(/^\[语音\]\s*/, '');
    return text;
}
function comment(ui, e, x, root, age) {
    const { p } = ui;
    const child = x.id !== root.id;
    const likes = (x.likes || 0) + Number(!!x.liked);
    const target =
        child && root.id !== x.parent && x.replyTo
            ? '<span class="w-target">回复 ' + esc(x.replyTo) + '：</span>'
            : '';
    const photo = fileUrl(x.media);
    const audio = fileUrl(x.media, true);
    const body = attachmentText(x.text, photo, audio);
    const attachment = photo
        ? btn(
              'w-noteImage',
              '查看评论图片',
              '<img alt="评论图片" loading="lazy" src="' + esc(photo) + '">',
              x.id,
              'note-reply-img',
          )
        : audio
          ? '<audio controls preload="none" src="' + esc(audio) + '"></audio>'
          : '';
    const actions = p.guest
        ? ''
        : btn('w-reply', '回复', '回复', x.id, 'w-reply') +
          btn(
              'w-heart',
              x.liked ? '取消点赞评论' : '点赞评论',
              icon('Heart', 16, 1.6) + (likes ? formatCount(likes) : ''),
              x.id,
              'w-heart' + (x.liked ? ' hot' : ''),
          ) +
          (x.from === p.me ? '' : dislike(ui, x.id));
    return (
        '<div class="w-comment' +
        (child ? ' w-child' : '') +
        '"' +
        (x.replyTo ? ' aria-label="回复 @' + esc(x.replyTo) + '"' : '') +
        ' data-comment="' +
        esc(x.id) +
        '">' +
        avatar(x.from, p, child ? 24 : 37) +
        '<div><b>' +
        esc(x.from) +
        (x.from === e.from ? '<span class="w-op">作者</span>' : '') +
        '</b>' +
        (body ? '<p>' + target + richText(body) + '</p>' : '') +
        attachment +
        '<small>' +
        esc(x.background && e.age ? age(x.age || Math.floor(e.age / 2)) : x.time || '刚刚') +
        actions +
        '</small></div></div>'
    );
}
function commentList(ui, e, rows, age) {
    return threads(rows, ui.noteSort)
        .map(({ row, children }) => {
            const expanded = ui.expanded.has(row.id);
            const shown = expanded ? children : children.slice(0, 1);
            const more =
                children.length > 1
                    ? btn(
                          'w-thread',
                          '切换回复',
                          expanded ? '收起回复' : '展开 ' + (children.length - 1) + ' 条回复',
                          row.id,
                          'note-thread',
                      )
                    : '';
            return comment(ui, e, row, row, age) + shown.map((x) => comment(ui, e, x, row, age)).join('') + more;
        })
        .join('');
}

export function noteDetail(ui, e, media, draw, age) {
    const { p, world } = ui;
    const { comments } = world.state(e);
    const header =
        '<div class="note-head">' +
        btn('w-back', '返回', icon('ChevronLeft', 23), '', 'w-hit') +
        ui.author(e, true) +
        (p.guest ? '' : btn('w-share', '分享', icon('NoteShare', 24, 1.6), e.id, 'w-hit')) +
        '</div>';
    const field = p.guest
        ? ''
        : '<div class="quick-comment">' +
          avatar(p.me, p, 37) +
          '<div>' +
          btn('w-comment', '写评论', '爱评论的人运气都不差', e.id, 'say-something') +
          btn('w-voiceComment', '添加语音评论', icon('Mic', 20, 1.7), e.id) +
          btn('w-imageComment', '添加图片评论', icon('Image', 20, 1.7), e.id) +
          '</div></div>';
    const order = (ui.noteSort === '默认' ? '' : ui.noteSort + ' · ') + '共 ' + comments.length + ' 条评论';
    // Don't repeat the cover on the next line. Keep unabridged text accessible on long notes.
    const full = e.title || e.text || '';
    const heading = !media && e.title && e.text !== full && /^([^\n。！？]{2,16}[。！？])/.exec(e.text)?.[1];
    const content =
        media || Array.from(full).length > 60
            ? ui.postText(e, draw)
            : e.text && e.text !== full
              ? ui.postText(
                    { ...e, title: heading || '', text: heading ? e.text.slice(heading.length).trim() : e.text },
                    draw,
                )
              : '';
    const art = draw
        ? ' data-post-art="' + esc(e.id) + '" tabindex="0" aria-haspopup="dialog" aria-label="长按打开配图操作"'
        : '';
    return (
        header +
        '<main><div class="w-detail note-detail">' +
        (media || '<div' + art + '>' + noteCover(e, true) + '</div>') +
        content +
        '<div class="note-time"><span>' +
        esc(e.age ? age(e.age) : e.time || '刚刚') +
        '</span>' +
        (e.from === p.me ? '' : dislike(ui, e.id, true)) +
        '</div>' +
        '<div class="note-order">' +
        btn('w-noteOrder', '评论排序', order + icon('NoteSort', 15, 1.5), e.id) +
        (p.guest ? '' : btn('w-replies', '看看新回复', icon('RefreshCw', 15, 1.6), e.id)) +
        '</div>' +
        field +
        commentList(ui, e, comments, age) +
        '</div></main>' +
        ui.socialBar(e)
    );
}

export function showComment(ui, id) {
    const post = ui.world.find('xhs', ui.id);
    if (!post) return;
    const list = ui.world.state(post).comments;
    const target = threads(list).find(({ children }) => children.some((x) => x.id === id));
    if (target) ui.expanded.add(target.row.id);
    ui.v.paint(true);
    const m = ui.v.$('main');
    const element = [...m.querySelectorAll('[data-comment]')].find((el) => el.dataset.comment === id);
    if (element) m.scrollTop += element.getBoundingClientRect().top - m.getBoundingClientRect().top - 50;
}

export function noteAction(ui, key, id) {
    const { v, p, world } = ui;
    if (key === 'dislike' && !p.guest) {
        if (ui.dislikes.has(id)) ui.dislikes.delete(id);
        else ui.dislikes.add(id);
        v.paint(true);
    } else if (key === 'thread') {
        if (ui.expanded.has(id)) ui.expanded.delete(id);
        else ui.expanded.add(id);
        v.paint(true);
    } else if (key === 'noteOrder') {
        v.tools.sheet(
            '评论排序',
            '<div class="wb-options">' +
                ['默认', '最新', '最热']
                    .map((label) =>
                        btn('w-sortNote', label, label + (label === ui.noteSort ? icon('Check', 16) : ''), label),
                    )
                    .join('') +
                '</div>',
        );
    } else if (key === 'sortNote') {
        v.dismiss();
        ui.noteSort = id;
        v.paint(true);
    } else if (key === 'noteImage') {
        const post = world.find('xhs', ui.id);
        const src = post && fileUrl(world.state(post).comments.find((x) => x.id === id)?.media);
        if (src) v.tools.sheet('评论图片', '<img class="w-full-photo" src="' + esc(src) + '" alt="评论图片">');
    } else return false;
    return true;
}

// Upload only after the user presses Send. The model gets just text and the
// media type, never the audio, picture, file name or personal file URL.
export function composeNote(ui, id, kind) {
    const { v } = ui;
    const voice = kind === 'voiceComment';
    v.tools.sheet(
        voice ? '语音评论' : '图片评论',
        '<div class="note-attach"><input id="note-file" type="file" ' +
            (voice ? 'accept="audio/*" capture' : 'accept="image/*"') +
            '>' +
            (voice ? '<audio controls hidden></audio>' : '<img alt="预览" hidden>') +
            '</div>' +
            '<textarea id="w-comment" maxlength="360" placeholder="说点什么…"></textarea>' +
            btn('w-sendNote', '发送', '发送', id, 'done'),
    );
    const input = v.$('#note-file');
    const preview = v.$('.note-attach ' + (voice ? 'audio' : 'img'));
    input.onchange = () => {
        if (v.tools.temp) URL.revokeObjectURL(v.tools.temp);
        const file = input.files[0];
        preview.hidden = !file;
        if (file) preview.src = v.tools.temp = URL.createObjectURL(file);
    };
    input.click();
}

export async function sendNote(ui, id, b) {
    const { p, v, world } = ui;
    const serial = p.serial;
    const input = v.$('#note-file');
    const file = input.files[0];
    const voice = !!v.$('.note-attach audio');
    if (!file || !file.type.startsWith(voice ? 'audio/' : 'image/'))
        return v.tip(voice ? '请选择一段音频' : '请选择图片');
    const text = (voice ? '[语音] ' : '[图片] ') + v.$('#w-comment').value.trim();
    const valid = () =>
        b.isConnected &&
        serial === p.serial &&
        p.current() &&
        !p.guest &&
        ui.id === id &&
        ui.app === 'xhs' &&
        world.writable;
    b.disabled = input.disabled = true;
    try {
        const blob = voice ? file : await prepareImage(file, 'photo');
        if (!valid()) return;
        const src = await saveFile(p, blob);
        if (!valid()) return;
        if (!world.act('xhs', id, 'comment', text, '', src)) return v.tip('无法评论，请检查原文');
        v.dismiss();
        showComment(ui, world.state(world.find('xhs', id)).comments.at(-1).id);
    } catch {
        v.tip(voice ? '请使用 8 MB 内的 MP3、M4A、WAV、OGG 或 WebM 音频' : '图片无法上传，请重新选择');
    } finally {
        b.disabled = input.disabled = false;
    }
}
