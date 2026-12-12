const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const built = fs.readFileSync(require('node:path').join(__dirname, '../dist/electron/main.js'), 'utf8').replaceAll('electron_1.ipcMain', 'ipcMain')

test('playback status tracks play/pause, rejects non-player reports and clears on close', () => {
  const handlers = {}
  const main = { mainFrame: {}, isDestroyed: () => false }
  const player = { mainFrame: {}, isDestroyed: () => false, close() {} }
  const context = vm.createContext({
    ipcMain: { handle: (name, handler) => { handlers[name] = handler } },
    mainWindow: { webContents: main, isDestroyed: () => false, contentView: { removeChildView() {} } },
    playerView: { webContents: player }, playbackStatus: null,
    pipBrowsingMain: true, pictureInPictureOwner: {}, activePiPWindow: () => null,
    scheduleWindowsPlayer() {}, playerFrames: new Map(), freeMiniWindow: null, jioMiniWindow: null,
  })
  const trust = built.slice(built.indexOf('function trustedMainFrame('), built.indexOf("ipcMain.handle('player:view-open'"))
  const handlersSource = built.slice(built.indexOf("ipcMain.handle('player:playback-status'"), built.indexOf("ipcMain.handle('player:view-close'"))
  vm.runInContext(trust + handlersSource, context)
  const report = handlers['player:playback-status'], get = handlers['player:get-playback-status']
  const fromMain = { sender: main, senderFrame: main.mainFrame }
  const fromPlayer = { sender: player, senderFrame: player.mainFrame }
  report(fromMain, 'f123', true)
  assert.equal(get(fromMain), null)
  report(fromPlayer, 'f123', true)
  assert.equal(get(fromMain).playing, true)
  assert.equal(get(fromMain).channelId, 'f123')
  report(fromPlayer, 'f123', false)
  assert.equal(get(fromMain).playing, false)
  report({ sender: player, senderFrame: {} }, 'other', true)
  report(fromPlayer, 'other', 'yes')
  assert.equal(get(fromMain).channelId, 'f123')
  assert.throws(() => get({ sender: {}, senderFrame: {} }))
  const close = built.slice(built.indexOf('function closePlayerView()'), built.indexOf('function createPlayerRenderer('))
  vm.runInContext(close + '\nclosePlayerView()', context)
  assert.equal(get(fromMain), null)
})
