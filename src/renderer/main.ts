import { favouritesScreen } from './ui/favourites'
import { renameScreen } from './ui/rename'
import { App } from './ui/app'
import { Platform } from './platform'
import { browserScreen } from './ui/browser'
import { disclaimerScreen } from './ui/disclaimer'
import { countryScreen } from './ui/country'
import { guideScreen } from './ui/guide'
import { freeGuideScreen } from './ui/freeguide'
import { homeScreen } from './ui/home'
import { languageScreen } from './ui/language'
import { loginScreen } from './ui/login'
import { playerScreen } from './ui/player'
import { playlistScreen } from './ui/playlist'
import { searchScreen } from './ui/search'
import { settingsScreen } from './ui/settings'

App.register('login', loginScreen)
App.register('language', languageScreen)
App.register('home', () => homeScreen())
App.register('jiotv', () => browserScreen('jio'))
App.register('freetv', () => browserScreen('free'))
App.register('hd', () => browserScreen('hd'))
App.register('guide', guideScreen)
App.register('freeguide', freeGuideScreen)
App.register('favs', favouritesScreen)
App.register('rename', renameScreen)
App.register('search', () => searchScreen())
App.register('settings', settingsScreen)
App.register('playlist', playlistScreen)
App.register('player', playerScreen)
App.register('disclaimer', disclaimerScreen)
App.register('country', countryScreen)

import * as Api from './api'
import { Catalog } from './catalog'
import { resolve } from './playback'
import { Free } from './free'
import { logoBox } from './ui/widgets'
;(window as any).__v = { Api, Catalog, Free, logoBox, resolve, App } // debugging hook (used by the emulator test scripts)

Platform.init()
App.start()

