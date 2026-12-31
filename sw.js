// Installability only: never cache private documents, requests, uploads or edited media.
self.addEventListener('install', event => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => { /* browser performs normal authenticated network fetch */ });
