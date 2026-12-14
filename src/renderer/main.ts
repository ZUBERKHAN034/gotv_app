import { favouritesScreen } from './ui/favourites'
import { renameScreen } from './ui/rename'
import { App } from './ui/app'
import { Platform } from './platform'
import { browserScreen } from './ui/browser'
import { disclaimerScreen } from './ui/disclaimer'
import { countryScreen } from './ui/country'
import { genreScreen } from './ui/genre'
import { guideScreen } from './ui/guide'
import { freeGuideScreen } from './ui/freeguide'
import { homeScreen } from './ui/home'
import { languageScreen } from './ui/language'
import { loginScreen } from './ui/login'
import { playerScreen } from './ui/player'
import { playlistScreen } from './ui/playlist'
import { searchScreen } from './ui/search'
import { settingsScreen } from './ui/settings'
import { diagnosticsScreen } from './ui/diagnostics'
import { installWindowsChrome } from './ui/windows-chrome'

App.register('login', loginScreen)
App.register('language', languageScreen)
App.register('home', () => homeScreen())
App.register('jiotv', () => browserScreen('jio'))
App.register('freetv', () => browserScreen('free'))
App.register('hd', () => browserScreen('hd'))
App.register('genre', genreScreen)
App.register('guide', guideScreen)
App.register('freeguide', freeGuideScreen)
App.register('favs', favouritesScreen)
App.register('rename', renameScreen)
App.register('search', params => searchScreen(params))
App.register('settings', settingsScreen)
App.register('diagnostics', diagnosticsScreen)
App.register('playlist', playlistScreen)
App.register('player', playerScreen)
App.register('disclaimer', disclaimerScreen)
App.register('country', countryScreen)

import * as Api from './api'
import { Catalog } from './catalog'
import { resolve } from './playback'
import { Free } from './free'
import { FreeFallback } from './free-fallback'
import { logoBox } from './ui/widgets'
;(window as any).__v = { Api, Catalog, Free, logoBox, resolve, App } // debugging hook (used by the emulator test scripts)

Platform.init()
const disposeWindowsChrome = installWindowsChrome()
window.addEventListener('unload', disposeWindowsChrome, { once: true })
if (new URLSearchParams(location.search).has('playerView')) {
  window.goTvDesktop.onPlayerViewInit((value) => {
    try {
      const params = value as any
      if (params.viewCatalog) {
        Free.channels = params.viewCatalog.free || []
        Free.catalogSource = params.viewCatalog.source || 'custom'
        void FreeFallback.load(Free.channels, Free.catalogSource)
        Catalog.all = params.viewCatalog.jio || []
        Catalog.playable.clear()
        Catalog.all.forEach((channel) => Catalog.playable.add(channel.id))
        Catalog.loadSavedFavourites()
      }
      App.startPlayerView(params)
    } catch (error) { console.error('Invalid player view parameters', error) }
  })
} else {
  window.goTvDesktop.onPlayerViewNavigate((name, params) => App.go(name as any, params))
  window.goTvDesktop.onServiceState((state) => { if (state.running) Catalog.serviceReady() })
  App.start()
}

