'use strict';
// Keeps one whole version of the game on the device. tools/export_pages.sh fills in the two lines below.
const VERSION = '81cd5fc68cbc';
const FILES = ['./','app.js','engine.bin','icon512.png','index.apple-touch-icon.png','index.audio.position.worklet.js','index.audio.worklet.js','index.icon.png','index.js','index.pck','lean.js','manifest.webmanifest','page.css','page.js'];
const NAME = `supply-chain-tycoon ${VERSION}`;

self.addEventListener('install', (e) => {
	e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
	e.waitUntil(caches.keys()
		.then((all) => Promise.all(all.filter((n) => n.startsWith('supply-chain-tycoon ') && n !== NAME).map((n) => caches.delete(n))))
		.then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'now') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
	const url = new URL(e.request.url);
	if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
	const what = e.request.mode === 'navigate' ? './' : e.request;
	e.respondWith(caches.open(NAME).then((c) => c.match(what, { ignoreSearch: true })).then((kept) => kept || fetch(e.request)));
});
