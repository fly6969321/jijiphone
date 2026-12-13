import { existsSync, copyFileSync, mkdirSync, readFileSync, lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

if (!existsSync('server.js') || !existsSync('src/plugin-loader.js')) throw Error('请在 SillyTavern 根目录运行');
const dest = join('plugins', 'jiji-music');
const files = ['package.json', 'package-lock.json', 'index.mjs', 'voice-http.js'];
if (
    existsSync(dest) &&
    (lstatSync(dest).isSymbolicLink() ||
        !existsSync(join(dest, 'package.json')) ||
        JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8')).name !== 'jiji-music')
)
    throw Error('目标目录已有其他内容');
mkdirSync(dest, { recursive: true });
for (const file of files) {
    const target = join(dest, file);
    if (existsSync(target) && lstatSync(target).isSymbolicLink()) throw Error('请勿使用符号链接安装');
    copyFileSync(new URL('./' + file, import.meta.url), target);
}
const run = spawnSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: dest,
    stdio: 'inherit',
    shell: process.platform === 'win32',
});
if (run.status !== 0) throw Error('安装依赖失败，请检查 Node.js 和 npm 连接后重试');
console.log('已安装到 plugins/jiji-music。请检查 config.yaml 中的 enableServerPlugins 设置并重启酒馆。');
