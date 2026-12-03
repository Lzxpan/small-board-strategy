'use strict';

// Public settings only. TURN keys and Turnstile secrets belong in Worker secrets.
window.FANGCUN_ONLINE_CONFIG = Object.freeze({
  // Public Open Relay demo credentials, also published in p2pcf's default TURN config.
  // Current relay availability is unverified; see docs/TURN_SETUP.md for sources.
  // Never paste credentials from your private TURN account into this file.
  publicTestIceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turn:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  turnCredentialsUrl: '',
  turnstileSiteKey: '',
});
