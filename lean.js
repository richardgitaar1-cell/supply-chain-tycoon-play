'use strict';
// The engine says everything again for every thing it draws: which buffers, which
// textures, which numbers. A yard that has grown takes 25,000 such calls a picture,
// and Safari carries each of them to another process. This stands between the engine
// and WebGL and passes on only what changes something. The picture stays the same to
// the last pixel; tools/web_lean_check.js compares them.
window.lean = (gl) => {
	const ARRAY = gl.ARRAY_BUFFER;
	const ELEMENTS = gl.ELEMENT_ARRAY_BUFFER;
	const real = {};
	const put = (name, make) => {
		real[name] = gl[name].bind(gl);
		gl[name] = make(real[name]);
	};
	const SLOTS = gl.getParameter(gl.MAX_VERTEX_ATTRIBS);

	// --- Buffers and the arrays that read them ---------------------------------------------
	// "want" is what the engine asked for, "have" what WebGL knows. Before a drawing the
	// one becomes the other, so what is switched off and on in between costs nothing.

	const shapes = new Map();
	const shape = (vao) => {
		let s = shapes.get(vao);
		if (!s) {
			s = { on: 0, isOn: 0, late: 0, every: new Uint32Array(SLOTS), isEvery: new Uint32Array(SLOTS), from: new Array(SLOTS).fill(null), elements: null };
			shapes.set(vao, s);
		}
		return s;
	};
	let wantVao = null;
	let haveVao = null;
	let s = shape(null);
	let wantArray = null;
	let haveArray = null;

	const settleVao = () => {
		if (haveVao !== wantVao) {
			haveVao = wantVao;
			real.bindVertexArray(wantVao);
		}
	};
	const settleArray = () => {
		if (haveArray !== wantArray) {
			haveArray = wantArray;
			real.bindBuffer(ARRAY, wantArray);
		}
	};
	const settle = () => {
		settleVao();
		let turned = s.on ^ s.isOn;
		while (turned) {
			const i = 31 - Math.clz32(turned);
			turned ^= 1 << i;
			if (s.on & (1 << i)) real.enableVertexAttribArray(i);
			else real.disableVertexAttribArray(i);
		}
		s.isOn = s.on;
		while (s.late) {
			const i = 31 - Math.clz32(s.late);
			s.late ^= 1 << i;
			if (s.every[i] !== s.isEvery[i]) {
				s.isEvery[i] = s.every[i];
				real.vertexAttribDivisor(i, s.every[i]);
			}
		}
	};

	put('bindVertexArray', () => (vao) => {
		if (vao === wantVao) return;
		wantVao = vao;
		s = shape(vao);
	});
	put('deleteVertexArray', (f) => (vao) => {
		if (!vao) return;
		shapes.delete(vao);
		if (haveVao === vao) haveVao = null; // WebGL lets go of it by itself
		if (wantVao === vao) {
			wantVao = null;
			s = shape(null);
		}
		f(vao);
	});
	put('enableVertexAttribArray', () => (i) => { s.on |= 1 << i; });
	put('disableVertexAttribArray', () => (i) => { s.on &= ~(1 << i); });
	put('vertexAttribDivisor', () => (i, n) => {
		s.every[i] = n;
		s.late |= 1 << i;
	});
	const pointer = (f, whole) => (i, size, type, a, b, c) => {
		const even = whole ? false : a;
		const stride = whole ? a : b;
		const at = whole ? b : c;
		const p = s.from[i];
		if (p && p.buffer === wantArray && p.at === at && p.stride === stride && p.size === size && p.type === type && p.even === even && p.whole === whole) return;
		settleVao();
		settleArray();
		if (p) {
			p.buffer = wantArray;
			p.at = at;
			p.stride = stride;
			p.size = size;
			p.type = type;
			p.even = even;
			p.whole = whole;
		} else {
			s.from[i] = { buffer: wantArray, at, stride, size, type, even, whole };
		}
		if (whole) f(i, size, type, a, b);
		else f(i, size, type, a, b, c);
	};
	put('vertexAttribPointer', (f) => pointer(f, false));
	put('vertexAttribIPointer', (f) => pointer(f, true));
	put('bindBuffer', (f) => (target, buffer) => {
		if (target === ARRAY) {
			wantArray = buffer;
		} else if (target === ELEMENTS) {
			if (s.elements === buffer) return;
			settleVao();
			s.elements = buffer;
			f(target, buffer);
		} else {
			f(target, buffer);
		}
	});
	put('deleteBuffer', (f) => (buffer) => {
		if (!buffer) return;
		if (wantArray === buffer) wantArray = null;
		if (haveArray === buffer) haveArray = null;
		for (const one of shapes.values()) { // said again when it is needed again
			if (one.elements === buffer) one.elements = undefined;
			for (let i = 0; i < SLOTS; i += 1) if (one.from[i] && one.from[i].buffer === buffer) one.from[i] = null;
		}
		f(buffer);
	});
	for (const name of ['bufferData', 'bufferSubData', 'getBufferSubData', 'getBufferParameter', 'copyBufferSubData']) {
		put(name, (f) => (...what) => {
			if (name === 'copyBufferSubData') {
				settleArray();
				settleVao();
			} else if (what[0] === ARRAY) {
				settleArray();
			} else if (what[0] === ELEMENTS) {
				settleVao();
			}
			return f(...what);
		});
	}
	put('drawArrays', (f) => (a, b, c) => { settle(); f(a, b, c); });
	put('drawElements', (f) => (a, b, c, d) => { settle(); f(a, b, c, d); });
	put('drawArraysInstanced', (f) => (a, b, c, d) => { settle(); f(a, b, c, d); });
	put('drawElementsInstanced', (f) => (a, b, c, d, e) => { settle(); f(a, b, c, d, e); });
	put('drawRangeElements', (f) => (a, b, c, d, e, g) => { settle(); f(a, b, c, d, e, g); });
	put('getVertexAttrib', (f) => (a, b) => { settle(); return f(a, b); });

	// After every picture the page asks where drawing goes and whether it is cut off.

	const asked = new Map();
	for (const [name, on] of [['enable', true], ['disable', false]]) {
		put(name, (f) => (what) => {
			if (what === gl.SCISSOR_TEST) asked.set(what, on);
			f(what);
		});
	}
	put('bindFramebuffer', (f) => (target, frame) => {
		if (target !== gl.READ_FRAMEBUFFER) asked.set(gl.FRAMEBUFFER_BINDING, frame);
		f(target, frame);
	});
	put('deleteFramebuffer', (f) => (frame) => {
		asked.delete(gl.FRAMEBUFFER_BINDING);
		f(frame);
	});

	// --- Textures ----------------------------------------------------------------------------

	const units = [];
	for (let i = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS); i > 0; i -= 1) units.push(new Map());
	let wantUnit = 0;
	let haveUnit = 0;
	const settleUnit = () => {
		if (haveUnit !== wantUnit) {
			haveUnit = wantUnit;
			real.activeTexture(gl.TEXTURE0 + wantUnit);
		}
	};
	put('activeTexture', () => (unit) => { wantUnit = unit - gl.TEXTURE0; });
	put('bindTexture', (f) => (target, texture) => {
		const bound = units[wantUnit];
		if (bound.get(target) === texture) return;
		settleUnit();
		bound.set(target, texture);
		f(target, texture);
	});
	put('deleteTexture', (f) => (texture) => {
		if (!texture) return;
		for (const bound of units) for (const [target, one] of bound) if (one === texture) bound.delete(target);
		f(texture);
	});
	for (const name of ['texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D', 'texParameteri', 'texParameterf', 'getTexParameter', 'generateMipmap', 'getParameter']) {
		put(name, (f) => (...what) => {
			if (name === 'getParameter' && asked.has(what[0])) return asked.get(what[0]);
			settleUnit();
			if (name === 'getParameter') { // the only one that can look at what was put off
				settleVao();
				settleArray();
			}
			return f(...what);
		});
	}

	// --- Programs and their numbers -----------------------------------------------------------
	// A place of a number belongs to one program and lives as long as its linking.

	let program = null;
	put('useProgram', (f) => (p) => {
		if (p === program) return;
		program = p;
		f(p);
	});
	put('linkProgram', (f) => (p) => {
		if (p === program) program = undefined; // using it again is what makes the new one count
		f(p);
	});
	for (const name of ['uniform1f', 'uniform1i', 'uniform1ui']) {
		put(name, (f) => (place, x) => {
			if (!place || place.said === x) return;
			place.said = x;
			f(place, x);
		});
	}
	for (const [name, size] of [['uniform1fv', 1], ['uniform2fv', 2], ['uniform3fv', 3], ['uniform4fv', 4], ['uniform1iv', 1], ['uniform2iv', 2], ['uniform3iv', 3], ['uniform4iv', 4], ['uniform1uiv', 1], ['uniform2uiv', 2], ['uniform3uiv', 3], ['uniform4uiv', 4]]) {
		put(name, (f) => (place, from, at = 0, n = 0) => {
			if (!place) return;
			const count = n || from.length - at;
			if (count > size) { // a list, seldom the same
				place.said = null;
				f(place, from, at, n);
				return;
			}
			if (!differs(place, from, at, count)) return;
			f(place, from, at, n);
		});
	}
	for (const [name, size] of [['uniformMatrix2fv', 4], ['uniformMatrix3fv', 9], ['uniformMatrix4fv', 16]]) {
		put(name, (f) => (place, turned, from, at = 0, n = 0) => {
			if (!place) return;
			const count = n || from.length - at;
			if (count > size) place.said = null;
			else if (!differs(place, from, at, count)) return;
			f(place, turned, from, at, n);
		});
	}
	for (const name of ['uniform2f', 'uniform3f', 'uniform4f', 'uniform2i', 'uniform3i', 'uniform4i', 'uniform2ui', 'uniform3ui', 'uniform4ui']) {
		put(name, (f) => (place, ...what) => {
			if (!place) return;
			place.said = null;
			f(place, ...what);
		});
	}
	function differs(place, from, at, count) {
		let said = place.said;
		let other = false;
		if (!(said instanceof Array) || said.length !== count) {
			said = place.said = new Array(count);
			other = true;
		}
		for (let i = 0; i < count; i += 1) {
			if (said[i] !== from[at + i]) {
				said[i] = from[at + i];
				other = true;
			}
		}
		return other;
	}

	// --- Has the graphics chip finished? --------------------------------------------------------
	// Only asked to choose a buffer that is free. Asking makes the browser wait for the
	// other process, and every picture asks; after a few pictures the answer is yes.

	let turn = 0;
	const next = () => {
		turn += 1;
		requestAnimationFrame(next);
	};
	requestAnimationFrame(next);
	put('fenceSync', (f) => (a, b) => {
		const fence = f(a, b);
		if (fence) fence.turn = turn;
		return fence;
	});
	put('getSyncParameter', (f) => (fence, what) => {
		if (!fence || what !== gl.SYNC_STATUS || fence.turn === undefined) return f(fence, what);
		return turn - fence.turn >= 3 ? gl.SIGNALED : gl.UNSIGNALED;
	});
	return gl;
};

{
	const plain = /[?&]plain\b/.test(window.location.search); // to compare, see tools/web_lean_check.js
	const get = HTMLCanvasElement.prototype.getContext;
	let done = null;
	HTMLCanvasElement.prototype.getContext = function getContext(kind, ...how) {
		const gl = get.call(this, kind, ...how);
		if (gl && gl !== done && kind === 'webgl2' && this.id === 'canvas' && !plain) {
			done = gl;
			window.lean(gl);
		}
		return gl;
	};
}
