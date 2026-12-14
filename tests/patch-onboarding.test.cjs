const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('Windows platform marker exists synchronously before caption installation', () => {
  const code = ts.transpileModule(fs.readFileSync('src/renderer/platform.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  for (const [agent, expected] of [['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows-desktop'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'mac-titlebar']]) {
    const classes = new Set(), exports = {};
    vm.runInNewContext(code, { exports, navigator: { userAgent: agent }, document: {
      documentElement: { classList: { add: value => classes.add(value) } },
      addEventListener() { throw Error('Platform initialization must not wait for DOMContentLoaded'); },
    } });
    exports.Platform.init();
    assert.deepEqual([...classes], [expected]);
  }
  const main = fs.readFileSync('src/renderer/main.ts', 'utf8');
  assert.ok(main.indexOf('Platform.init()') < main.indexOf('const disposeWindowsChrome = installWindowsChrome()'));
});

test('patch uses one stable, isolated onboarding profile on every platform', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  // Later patch releases must retain this profile rather than forcing setup again.
  assert.equal(pkg.goTvFreshStartId, 'onboarding-2-1-1');
  const main = fs.readFileSync('electron/main.ts', 'utf8');
  const start = main.indexOf('const profileName =');
  const end = main.indexOf('const userDataDirectory', start);
  const compute = id => vm.runInNewContext(`${main.slice(start, end)}; profileName`, { freshStartId: id });
  const fresh = compute(pkg.goTvFreshStartId);
  assert.equal(fresh, 'dev.gotv.desktop.fresh-onboarding-2-1-1');
  assert.notEqual(fresh, compute(undefined));
  assert.equal(fresh, compute(pkg.goTvFreshStartId), 'later launches reuse the new profile');
  assert.match(fs.readFileSync('electron/services/jiotv-go.ts', 'utf8'), /JIOTV_PATH_PREFIX: path.join\(app.getPath\('userData'\), 'jiotv_go'\)/);
});
