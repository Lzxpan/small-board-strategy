'use strict';

// The default data path is encrypted WebSocket relay; it needs no TURN account.
// Public settings only. Never put private service keys here.
window.FANGCUN_ONLINE_CONFIG = Object.freeze({
  transport: 'relay',
  relayUrls: ['wss://relay.primal.net', 'wss://relay.ditto.pub', 'wss://nos.lol', 'wss://relay.damus.io'],
  // Optional WebRTC configuration for deployments which explicitly select that path.
  publicTestIceServers: [],
  turnCredentialsUrl: '',
  turnstileSiteKey: '',
});
