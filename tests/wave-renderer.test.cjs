const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync('src/renderer/components/liquid-glass/glass-wave-renderer.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function setup({ parallel = true } = {}) {
  let complete = false, lost = false, valid = true, now = 0, serial = 0, links = 0;
  const reads = [], timers = [], deletedPrograms = [], deletedShaders = [];
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4, ARRAY_BUFFER: 5, STATIC_DRAW: 6,
    getExtension: () => parallel ? { COMPLETION_STATUS_KHR: 7 } : null,
    createProgram: () => ({ id: ++serial }), createShader: () => ({ id: ++serial }),
    shaderSource() {}, compileShader() {}, attachShader() {}, bindAttribLocation() {}, flush() {},
    linkProgram() { links++; },
    getProgramParameter(program, key) {
      reads.push(key);
      if (key === 7) {
        assert.equal(links, 4, 'all links must be submitted before polling any job');
        return complete;
      }
      if (parallel) assert.ok(complete, 'LINK_STATUS must not block while compilation is pending');
      return valid;
    },
    getProgramInfoLog: () => 'test link failure',
    getShaderParameter() {
      assert.equal(parallel, false, 'parallel creation must not block on individual shader status');
      return true;
    },
    isContextLost: () => lost,
    deleteShader(shader) { deletedShaders.push(shader); },
    deleteProgram(program) { deletedPrograms.push(program); },
    detachShader() {}, createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, deleteBuffer() {},
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports, performance: { now: () => now }, setTimeout: callback => timers.push(callback),
    require: () => ({ LUMPS: 4, COVER_ZONE: 2 }),
  });
  const canvas = { getContext: () => gl };
  return {
    create: () => exports.WaveRenderer.create(canvas), reads, timers, deletedPrograms, deletedShaders,
    get links() { return links; },
    complete() { complete = true; }, lose() { lost = true; }, invalidate() { valid = false; }, expire() { now = 3_000; },
    async tick() {
      for (const callback of timers.splice(0)) callback();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
  };
}

test('startup links all wave programs in parallel and polls before validating status', async () => {
  const s = setup(), pending = s.create();
  assert.equal(s.create(), pending, 'concurrent callers share the in-flight renderer');
  assert.equal(s.links, 4);
  assert.deepEqual(s.reads, [], 'submitting shaders must not synchronously query their status');
  await s.tick();
  assert.deepEqual(s.reads, [7]);
  s.complete(); await s.tick();
  const renderer = await pending;
  assert.equal(renderer.ok, true);
  assert.deepEqual(s.reads.slice(-4), [4, 4, 4, 4]);
  assert.equal(s.deletedShaders.length, 8);
  assert.equal(s.deletedPrograms.length, 0, 'the renderer owns its four linked programs');
  renderer.dispose();
  assert.equal(s.deletedPrograms.length, 4);
  assert.equal(s.timers.length, 0);
});

for (const [name, fail, message] of [
  ['context loss', 'lose', /context lost/],
  ['timeout', 'expire', /timed out/],
  ['link failure', 'invalidate', /link failure/],
]) {
  test(`startup shader ${name} releases all submitted resources`, async () => {
    const s = setup(), pending = s.create();
    const rejected = assert.rejects(pending, message);
    if (fail === 'invalidate') s.complete();
    s[fail](); await s.tick(); await rejected;
    assert.equal(s.deletedShaders.length, 8);
    assert.equal(s.deletedPrograms.length, 4);
    assert.equal(s.timers.length, 0);
  });
}

test('browsers without parallel compilation retain one synchronous renderer setup', async () => {
  const s = setup({ parallel: false });
  const renderer = await s.create();
  assert.equal(renderer.ok, true);
  assert.equal(s.links, 4);
  assert.deepEqual(s.reads, [4, 4, 4, 4]);
  assert.equal(s.timers.length, 0);
  renderer.dispose();
  assert.equal(s.deletedPrograms.length, 4);
});
