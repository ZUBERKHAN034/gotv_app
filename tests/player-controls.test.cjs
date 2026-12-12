const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

const built = fs.readFileSync(path.join(__dirname, '..', 'dist', 'electron', 'main.js'), 'utf8')
const start = built.indexOf('function playerControlScript(')
const end = built.indexOf('\nlet cdmState', start)
assert.ok(start >= 0 && end > start, 'built player control script exists')
const playerControlScript = vm.runInNewContext(`(${built.slice(start, end)})`)
const audioStart = built.indexOf('function audioSelectionScript(')
const audioEnd = built.indexOf('\nfunction playbackMonitorScript(', audioStart)
assert.ok(audioStart >= 0 && audioEnd > audioStart, 'built audio selection script exists')
const audioSelectionScript = vm.runInNewContext(`(${built.slice(audioStart, audioEnd)})`)

function run(action, value, video, player) {
  const script = playerControlScript(action, value)
  return vm.runInNewContext(script, { document: { querySelector: () => video, documentElement: { style: { setProperty() {} } } }, window: { player } })
}

test('Flowplayer tracks and volume use the shared controls', () => {
  const hls = {
    levels: [{ height: 480, bitrate: 900_000 }, { height: 720, bitrate: 2_000_000 }],
    audioTracks: [{ name: 'Hindi', lang: 'hi' }, { name: 'English', lang: 'en' }],
    audioTrack: 0, currentLevel: 0, autoLevelEnabled: true, nextLevel: -1,
  }
  const video = { volume: 1, muted: false, paused: false, style: { setProperty(name, value) { this[name] = value } } }
  const player = { hls, asel: { set(index) { hls.audioTrack = index } }, play() {}, pause() {} }
  let state = run('quality', 1, video, player)
  assert.equal(hls.nextLevel, 1)
  assert.deepEqual(Array.from(state.qualities, (track) => track.label), ['480p', '720p'])
  state = run('audio', 1, video, player)
  assert.equal(hls.audioTrack, 1)
  assert.equal(state.audios[1].selected, true)
  run('volume', 0.35, video, player)
  assert.equal(video.volume, 0.35)
  run('aspect', 'cover', video, player)
  assert.equal(video.style['object-fit'], 'cover')
})

test('Shaka variant tracks supply quality and audio without getAudioTracks', () => {
  const tracks = [
    { height: 480, language: 'hi', audioLabel: 'Hindi', bandwidth: 900_000, active: true },
    { height: 720, language: 'hi', audioLabel: 'Hindi', bandwidth: 2_000_000, active: false },
    { height: 480, language: 'en', audioLabel: 'English', bandwidth: 900_000, active: false },
  ]
  const config = { abr: { enabled: true } }
  const shaka = {
    getVariantTracks: () => tracks,
    getConfiguration: () => config,
    configure(next) { config.abr.enabled = next.abr.enabled },
    selectVariantTrack(track) { tracks.forEach((candidate) => { candidate.active = candidate === track }) },
    selectAudioLanguage(language) { this.selectedAudio = language },
  }
  const video = { volume: 1, muted: false, paused: false, style: { setProperty() {} }, ui: { getControls: () => ({ getPlayer: () => shaka }) } }
  let state = run('', undefined, video, null)
  assert.equal(state.audios.length, 2)
  assert.equal(state.qualities.length, 2)
  state = run('quality', 720, video, null)
  assert.equal(config.abr.enabled, false)
  assert.equal(tracks[1].active, true)
  const english = state.audios.find((track) => track.language === 'en')
  run('audio', english.index, video, null)
  assert.equal(shaka.selectedAudio, 'en')
})

test('HLS duplicate renditions keep their source indexes and selected tracks', () => {
  const hls = {
    levels: [{ height: 720, bitrate: 1_000_000 }, { height: 720, bitrate: 2_000_000 }, { height: 480, bitrate: 800_000 }],
    audioTracks: [{ name: 'Hindi', lang: 'hi' }, { name: 'Hindi', lang: 'hi' }, { name: 'English', lang: 'en' }],
    audioTrack: 1, currentLevel: 0, autoLevelEnabled: false, nextLevel: -1,
  }
  const video = { volume: 1, muted: false, paused: false }
  const player = { hls }
  let state = run('', undefined, video, player)
  assert.equal(state.qualities.length, 2)
  assert.equal(state.qualities[0].index, 0, 'selected rendition is retained')
  assert.equal(state.qualities[0].selected, true)
  assert.equal(state.audios.length, 2)
  assert.equal(state.audios[0].index, 1, 'selected duplicate audio keeps its actual source index')
  hls.autoLevelEnabled = true
  state = run('', undefined, video, player)
  assert.equal(state.qualities[0].index, 1, 'otherwise prefer the higher bitrate rendition')
  run('quality', state.qualities[1].index, video, player)
  assert.equal(hls.nextLevel, 2, 'selection uses source index, not deduplicated row position')
  run('quality', -1, video, player)
  assert.equal(hls.nextLevel, -1)
  run('audio', state.audios[1].index, video, player)
  assert.equal(hls.audioTrack, 2)
})

test('Travelxp restores the selected source track despite reversed language labels', async () => {
  for (const [preferred, expected] of [['en', 0], ['hi', 1]]) {
    const hls = { audioTracks: [{ name: 'English', lang: 'en' }, { name: 'Hindi', lang: 'hi' }], audioTrack: 1 - expected }
    const player = { hls, asel: { set(index) { hls.audioTrack = index } } }
    let tick = () => {}
    const script = audioSelectionScript([preferred], true)
    const result = vm.runInNewContext(script, {
      window: { player }, document: { addEventListener() {} },
      setInterval(callback) { tick = callback; return 1 }, clearInterval() {}, Date,
    })
    tick()
    assert.equal((await result).applied, true)
    assert.equal(hls.audioTrack, expected)
  }
})
