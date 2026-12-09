/** Keep the service iframe as a video surface; GO TV owns the playback controls. */
export const EMBEDDED_PLAYER_CSS = `
  html,body{width:100%!important;height:100%!important;margin:0!important;overflow:hidden!important;background:#000!important}
  #jiotv_go_player,.flowplayer,.shaka-video-container,[data-shaka-player-container]{width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;margin:0!important;background:#000!important}
  .fp-engine{width:100%!important;height:100%!important}
  .fp-ui,.fp-poster,.fp-waiting,.fp-message,.flowplayer-fatal,.shaka-controls-container,.shaka-spinner-container,.unmute-overlay{visibility:hidden!important;opacity:0!important;pointer-events:none!important}
  video{width:100%!important;height:100%!important;object-fit:var(--go-tv-object-fit,contain)!important;object-position:center center!important}
  video::-webkit-media-controls,video::-webkit-media-controls-enclosure{display:none!important}
`;
