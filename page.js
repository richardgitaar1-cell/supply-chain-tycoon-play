'use strict';
// The page around the game: loading, the size of the picture, text fields, sound
// and sleep on phones, and a second place to keep the yard. Written for Safari on
// iOS 16.4 and later; everything that may be missing in a sandboxed frame is tried,
// never expected. src/ui/phone/web.gd is the other side of window.sct.

window.sct = (() => {
	const MOST_RATIO = 3; // for words and buttons; how sharp the yard is, src/ui/phone/phone_quality.gd decides
	const KEPT = 'supply-chain-tycoon.kept';
	const $ = (what) => document.querySelector(what);
	const calls = { resize: [], hide: [] };
	const sounds = [];
	const store = findStore();
	let ratio = 1;
	let running = false;
	let failed = false;
	let lock = null;

	function findStore() {
		try {
			const s = window.localStorage;
			s.setItem(KEPT + '?', '1');
			s.removeItem(KEPT + '?');
			return s;
		} catch (_) {
			return null;
		}
	}

	const tell = (what) => calls[what].forEach((f) => {
		try { f(''); } catch (e) { console.error(e); }
	});

	// --- The picture -------------------------------------------------------------------

	function fit() {
		const box = $('#game').getBoundingClientRect();
		const canvas = $('#canvas');
		if (box.width < 2 || box.height < 2) return;
		ratio = Math.min(window.devicePixelRatio || 1, MOST_RATIO);
		const w = Math.round(box.width * ratio);
		const h = Math.round(box.height * ratio);
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		canvas.style.width = `${box.width}px`;
		canvas.style.height = `${box.height}px`;
		tell('resize');
	}

	function info() {
		const s = getComputedStyle($('#safe'));
		const edge = (side) => parseFloat(s[`padding${side}`]) || 0;
		const fingers = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches);
		return JSON.stringify({ ratio, safe: [edge('Left'), edge('Top'), edge('Right'), edge('Bottom')], touch: fingers, store: store !== null });
	}

	// --- How many pictures a second ------------------------------------------------------
	// Never by Engine.max_fps: a page cannot sleep, so the engine would go round and round
	// until it is time, keep the processor at work without a break and leave the browser none.

	let most = 0;
	const pace = { now: -1, last: 0, go: true };
	const frame = window.requestAnimationFrame.bind(window);
	const due = (now) => {
		if (now !== pace.now) { // one answer for all who ask about the same picture
			pace.now = now;
			pace.go = most === 0 || now - pace.last >= 1000 / most - 3;
			if (pace.go) pace.last = now;
		}
		return pace.go;
	};
	window.requestAnimationFrame = (f) => {
		const look = (now) => {
			if (due(now)) f(now);
			else frame(look);
		};
		return frame(look);
	};

	// --- Loading -----------------------------------------------------------------------

	function progress(part, words) {
		const n = Math.max(0, Math.min(100, Math.floor(part * 100)));
		$('#bar i').style.width = `${n}%`;
		$('#bar').setAttribute('aria-valuenow', n);
		$('#state').textContent = words || `${n} %`;
	}

	function trouble(title, words) {
		if (failed) return;
		failed = true;
		$('#trouble h2').textContent = title;
		$('#trouble p').textContent = words;
		$('#trouble').hidden = false;
	}

	// The engine is one file of 38 MB. It travels packed and is unpacked on the way in.
	function unpackEngine(packed) {
		const real = window.fetch.bind(window);
		window.fetch = async (what, options) => {
			const url = String(what && what.url ? what.url : what);
			if (!url.endsWith('.wasm')) return real(what, options);
			const answer = await real(packed, { credentials: 'same-origin' });
			if (!answer.ok || !answer.body) throw new Error(`${packed}: ${answer.status}`);
			const [look, all] = answer.body.tee();
			const reader = look.getReader();
			const first = (await reader.read()).value || new Uint8Array();
			reader.cancel().catch(() => {});
			const zipped = first[0] === 0x1f && first[1] === 0x8b; // some servers unpack by themselves
			const body = zipped ? all.pipeThrough(new DecompressionStream('gzip')) : all;
			return new Response(body, { status: 200, headers: { 'content-type': 'application/wasm' } });
		};
	}

	function missing() {
		if (typeof WebAssembly !== 'object' || typeof DecompressionStream !== 'function') return 'This browser is too old for the game. On an iPhone or iPad it needs iOS 16.4 or later.';
		try {
			if (document.createElement('canvas').getContext('webgl2')) return '';
		} catch (_) { /* the same as none */ }
		return 'This browser does not draw 3D pictures (WebGL 2). Lockdown mode or an old version can be the reason.';
	}

	function start(config) {
		const lacks = missing();
		if (lacks) {
			trouble('This will not work here', lacks);
			return;
		}
		unpackEngine('engine.bin');
		config.canvasResizePolicy = 0; // the size is ours, see fit()
		config.canvas = $('#canvas');
		config.onProgress = (now, all) => { if (all > 0) progress(now / all * 0.97, now >= all ? 'Opening the gates' : ''); };
		config.onExit = () => trouble('The game has stopped', 'Your yard was kept a moment ago.');
		fit();
		new Engine(config).startGame().catch((e) => {
			console.error(e);
			trouble('The game could not be loaded', `Check the connection and try again. (${String(e && e.message ? e.message : e).slice(0, 160)})`);
		});
	}

	function ready() {
		if (running) return;
		running = true;
		progress(1);
		$('#cover').classList.add('gone');
		setTimeout(() => $('#cover').remove(), 500);
	}

	// --- Text fields ----------------------------------------------------------------------

	function open(title, words, how, text, then) {
		const sheet = $('#sheet');
		const field = $(how === 'name' ? '#sheet input' : '#sheet textarea');
		$('#sheet h2').textContent = title;
		$('#sheet p').textContent = words;
		$('#sheet p').hidden = words === '';
		$('#sheet input').hidden = how !== 'name';
		$('#sheet textarea').hidden = how === 'name';
		$('#said').textContent = '';
		$('#yes').textContent = { name: 'Done', give: 'Copy', take: 'Load' }[how];
		$('#no').textContent = how === 'give' ? 'Close' : 'Cancel';
		field.value = text;
		field.readOnly = how === 'give';
		const close = () => {
			field.blur();
			field.value = '';
			sheet.hidden = true;
			window.scrollTo(0, 0); // iOS leaves the page where the keyboard pushed it
			$('#canvas').focus({ preventScroll: true });
		};
		$('#no').onclick = close;
		$('#sheet form').onsubmit = (e) => {
			e.preventDefault();
			const answer = field.value;
			if (how === 'give') {
				copy(field);
			} else {
				close();
				if (answer.trim() !== '') then(answer.trim());
			}
		};
		sheet.hidden = false;
		if (how !== 'give') field.focus();
	}

	function copy(field) {
		const done = (ok) => { $('#said').textContent = ok ? 'Copied' : 'Hold the text and choose Copy'; };
		const byHand = () => {
			field.focus();
			field.setSelectionRange(0, field.value.length);
			let ok = false;
			try { ok = document.execCommand('copy'); } catch (_) { /* said below */ }
			done(ok);
		};
		if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(field.value).then(() => done(true), byHand);
		else byHand();
	}

	// --- Sound, sleep and going away ------------------------------------------------------

	const Context = window.AudioContext || window.webkitAudioContext;
	if (Context) {
		window.AudioContext = class extends Context {
			constructor(...how) {
				super(...how);
				sounds.push(this);
			}
		};
	}
	try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (_) { /* plays along with music where it can */ }

	function wake() {
		for (const s of sounds) if (s.state !== 'running' && s.state !== 'closed') s.resume().catch(() => {});
		if (!lock && navigator.wakeLock && document.visibilityState === 'visible') {
			lock = 'asked';
			navigator.wakeLock.request('screen').then((l) => {
				lock = l;
				l.addEventListener('release', () => { lock = null; });
			}, () => { lock = 'refused'; });
		}
	}
	for (const e of ['touchend', 'mousedown', 'keydown']) window.addEventListener(e, wake, { capture: true, passive: true });

	function away() {
		if (running && !failed) tell('hide');
	}
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') away();
		else {
			wake();
			fit();
		}
	});
	window.addEventListener('pagehide', away);
	const upright = matchMedia('(orientation: portrait) and (max-width: 699px)');
	upright.addEventListener('change', () => { if (upright.matches) away(); });

	// --- The page holds still ---------------------------------------------------------------

	const inField = (e) => e.target instanceof Element && e.target.closest('#sheet') !== null;
	for (const e of ['gesturestart', 'gesturechange', 'contextmenu', 'dblclick', 'selectstart']) {
		document.addEventListener(e, (what) => { if (!inField(what)) what.preventDefault(); }, { passive: false });
	}
	document.addEventListener('touchmove', (e) => { if (!inField(e)) e.preventDefault(); }, { passive: false });

	$('#trouble button').addEventListener('click', () => window.location.reload());
	// Before the engine hears it: it would only call alert(), which a frame may not.
	$('#canvas').addEventListener('webglcontextlost', (e) => {
		e.preventDefault();
		e.stopImmediatePropagation();
		away();
		trouble('The picture was lost', 'The phone needed its memory for something else. Your yard is kept.');
	}, { capture: true });
	new ResizeObserver(fit).observe($('#game'));
	window.addEventListener('orientationchange', () => { for (const ms of [50, 350, 900]) setTimeout(fit, ms); });
	fit();
	try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (_) { /* not here */ }

	return {
		start,
		ready,
		rate: (n) => { most = n; },
		info,
		on: (what, f) => { calls[what].push(f); },
		ask: (title, text, then) => open(title, '', 'name', text, then),
		give: (title, words, text) => open(title, words, 'give', text, null),
		take: (title, words, then) => open(title, words, 'take', '', then),
		keep: (text) => {
			try {
				if (store) store.setItem(KEPT, text);
			} catch (_) { /* full: the file of the game is still there */ }
		},
		kept: () => {
			try { return (store && store.getItem(KEPT)) || ''; } catch (_) { return ''; }
		},
	};
})();
