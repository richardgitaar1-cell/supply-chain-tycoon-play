'use strict';
// Only in the build that has an address of its own (tools/export_pages.sh): there the game
// can stand on the home screen of a phone, fill it to the edges and be played without a net.
(() => {
	const $ = (what) => document.querySelector(what);
	const alone = navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
	const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

	// iOS keeps the yards of the icon apart from those of Safari, so this is said before anybody plays.
	if (apple && !alone) $('#hint').hidden = false;

	// Some versions of iOS give an app on the home screen a page that is a little shorter than the
	// screen, with an empty strip below. The picture goes on to the edge; buttons stay where the page ends.
	const STRIP = 80;
	function fill() {
		const wide = innerWidth > innerHeight;
		const whole = wide ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
		const lacks = whole - innerHeight;
		const strip = alone && apple && lacks > 0 && lacks <= STRIP ? lacks : 0;
		$('#game').style.height = strip ? `${whole}px` : '';
		$('#safe').style.paddingBottom = strip ? `calc(env(safe-area-inset-bottom, 0px) + ${strip}px)` : '';
	}
	fill();
	addEventListener('resize', fill);
	addEventListener('orientationchange', () => { for (const ms of [50, 350, 900]) setTimeout(fill, ms); });

	// Everything is kept on the phone. A new version is fetched whole beside the old one and takes
	// over at the next start, never in the middle of a game.
	if (!('serviceWorker' in navigator)) return;
	const loading = () => $('#cover') !== null && !$('#cover').classList.contains('gone');
	const had = navigator.serviceWorker.controller !== null;
	let again = false;
	navigator.serviceWorker.addEventListener('controllerchange', () => {
		if (!had || again || !loading()) return;
		again = true;
		location.reload();
	});
	navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((all) => {
		if (all.waiting && loading()) all.waiting.postMessage('now');
	}).catch((e) => console.warn(e));
})();
