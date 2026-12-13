import { btn, esc } from './art.js';
import { studioAvailable, studioSites } from './studio.js';

export function siteLabel(p) {
    const { photoSite, socialSite } = p.prefs;
    if (!photoSite && !socialSite) return '跟随画室';
    const sites = studioSites();
    const name = (id) => sites.find((s) => s.id === id)?.name || '需重选';
    return photoSite === socialSite ? name(photoSite) : '分别设置';
}

export function openSites(tools) {
    const { p, v } = tools;
    if (p.guest) return v.tip('请回到自己的手机设置');
    const sites = studioSites();
    const active = sites.find((s) => s.active);
    const picker = (key, label) => {
        const id = p.prefs[key];
        const missing = id && !sites.some((s) => s.id === id);
        return (
            '<label>' +
            label +
            '<select id="' +
            key +
            '"><option value="">跟随画室' +
            (active ? ' · ' + esc(active.name) : '') +
            '</option>' +
            (missing
                ? '<option selected disabled value="' + esc(id) + '">原站点不可用，请重新选择</option>'
                : '') +
            sites
                .map(
                    (s) =>
                        '<option value="' +
                        esc(s.id) +
                        '" ' +
                        (s.id === id ? 'selected' : '') +
                        '>' +
                        esc([s.name, s.model].filter(Boolean).join(' · ')) +
                        '</option>',
                )
                .join('') +
            '</select></label>'
        );
    };
    const tip = sites.length
        ? '直接使用站点保存的模型、尺寸和密钥，画风跟随画室。自动生图、点按生成和重画都用这里的选择。不会切换正文站点。'
        : studioAvailable()
          ? '请更新叽叽画室至 1.8.61 或以上，刷新后再选择站点。'
          : '请启用叽叽画室 1.8.61 或以上并配置生图站。';
    tools.sheet(
        '画室生图站',
        '<div class="tts-box studio-sites">' +
            picker('photoSite', '微信照片') +
            picker('socialSite', '微博、小红书等应用配图') +
            '<p class="hint">' +
            tip +
            '</p>' +
            btn('sites-save', '保存生图站', '保存设置', '', 'done') +
            '</div>',
    );
    v.sheet.querySelector('[data-act="sites-save"]').onclick = () => {
        const opts = {};
        for (const key of ['photoSite', 'socialSite']) {
            const id = v.sheet.querySelector('#' + key).value;
            if (id && !studioSites().some((s) => s.id === id)) return v.tip('站点不可用，请重新选择');
            opts[key] = id;
        }
        p.setup(opts);
        v.dismiss();
        v.paint(true);
        v.tip('已保存生图站');
    };
}
