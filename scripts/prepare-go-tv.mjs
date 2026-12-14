import { cpSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const output = path.join(root, 'renderer');
const source = path.join(root, 'src/renderer');
const assets = path.join(root, 'src/renderer-assets');

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(source, path.join(output, 'src'), { recursive: true });
for (const asset of ['index.html', 'free-pip.html', 'v2-probe.html', 'theme.css', 'desktop.css', 'v2.css']) {
  cpSync(path.join(assets, asset), path.join(output, asset));
}
cpSync(path.join(assets, 'category-posters'), path.join(output, 'category-posters'), { recursive: true });
cpSync(path.join(assets, 'onboarding-channels'), path.join(output, 'onboarding-channels'), { recursive: true });
cpSync(path.join(assets, 'earth.png'), path.join(output, 'earth.png'));
cpSync(path.join(root, 'build/go-tv-icon.svg'), path.join(output, 'go-tv-icon.svg'));
cpSync(path.join(root, 'licenses/upstream-ui-MIT.txt'), path.join(output, 'UPSTREAM-LICENSE.txt'));
cpSync(path.join(source, 'components/LIQUID-GLASS-LICENSE.txt'), path.join(output, 'LIQUID-GLASS-LICENSE.txt'));
cpSync(path.join(root, 'LICENSE'), path.join(output, 'GO-TV-LICENSE.txt'));
cpSync(path.join(root, 'node_modules/flag-icons/flags/4x3'), path.join(output, 'flags'), { recursive: true });
cpSync(path.join(root, 'node_modules/flag-icons/LICENSE'), path.join(output, 'FLAG-ICONS-LICENSE.txt'));
cpSync(path.join(root, 'node_modules/hls.js/LICENSE'), path.join(output, 'HLSJS-LICENSE.txt'));
cpSync(path.join(root, 'node_modules/shaka-player/dist/shaka-player.dash.js'), path.join(output, 'shaka-player.dash.js'));
cpSync(path.join(root, 'node_modules/shaka-player/LICENSE'), path.join(output, 'SHAKA-LICENSE.txt'));
cpSync(path.join(root, 'licenses/THIRD_PARTY_NOTICES.md'), path.join(output, 'THIRD-PARTY-NOTICES.md'));
