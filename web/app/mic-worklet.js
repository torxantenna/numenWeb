// AudioWorklet that converts microphone audio to what numen reads from arecord:
// 16 kHz, 16-bit little-endian, mono. It posts 4096-byte chunks (numen's read
// size) as ArrayBuffers on its port.
//
// The Resampler class is also used by the tests, in Node.

"use strict";

// Converts float samples at inRate to 16-bit samples at outRate: a windowed-sinc
// low-pass filter (so higher frequencies don't alias into the speech band), then
// linear interpolation.
class Resampler {
	constructor(inRate, outRate = 16000) {
		this.step = inRate / outRate;
		if (inRate <= outRate) {
			this.h = new Float32Array([1]);
		} else {
			const cutoff = (0.46 * outRate) / inRate; // cycles per input sample
			const n = (Math.round(inRate / 200) | 1); // odd, so the filter is symmetric
			const m = n - 1;
			this.h = new Float32Array(n);
			let sum = 0;
			for (let k = 0; k < n; k++) {
				const x = k - m / 2;
				const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
				const blackman = 0.42 - 0.5 * Math.cos((2 * Math.PI * k) / m) + 0.08 * Math.cos((4 * Math.PI * k) / m);
				this.h[k] = sinc * blackman;
				sum += this.h[k];
			}
			for (let k = 0; k < n; k++) this.h[k] /= sum;
		}
		this.x = new Float32Array(0); // unconsumed input; x[0] is input sample `base`
		this.base = 0;
		this.t = this.h.length - 1; // time of the next output sample, in input samples
	}

	// Takes Float32Array samples in [-1, 1]; returns an Int16Array.
	push(input) {
		const x = new Float32Array(this.x.length + input.length);
		x.set(this.x);
		x.set(input, this.x.length);
		this.x = x;

		const h = this.h;
		const taps = h.length;
		const fir = (i) => { // filtered sample at x index i
			let s = 0;
			for (let k = 0; k < taps; k++) s += h[k] * x[i - k];
			return s;
		};
		const out = [];
		for (;;) {
			const n = Math.floor(this.t);
			const i = n - this.base;
			if (i + 1 >= x.length) break;
			const f0 = fir(i);
			const f1 = fir(i + 1);
			const v = f0 + (f1 - f0) * (this.t - n);
			out.push(Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
			this.t += this.step;
		}
		const drop = Math.floor(this.t) - (taps - 1) - this.base;
		if (drop > 0) {
			this.x = x.slice(drop);
			this.base += drop;
		}
		return Int16Array.from(out);
	}
}

// Collects 16-bit samples into chunks of numen's read size.
class Chunker {
	constructor(onChunk, bytes = 4096) {
		this.onChunk = onChunk;
		this.buf = new Int16Array(bytes / 2);
		this.n = 0;
	}
	push(samples) {
		let i = 0;
		while (i < samples.length) {
			const k = Math.min(samples.length - i, this.buf.length - this.n);
			this.buf.set(samples.subarray(i, i + k), this.n);
			this.n += k;
			i += k;
			if (this.n === this.buf.length) {
				// Int16Array uses the platform's byte order, which is little-endian
				// on everything browsers run on.
				this.onChunk(this.buf.buffer.slice(0));
				this.n = 0;
			}
		}
	}
}

if (typeof registerProcessor === "function") {
	registerProcessor("numen-mic", class extends AudioWorkletProcessor {
		constructor() {
			super();
			this.resampler = new Resampler(sampleRate);
			this.chunker = new Chunker((buf) => this.port.postMessage(buf, [buf]));
		}
		process(inputs) {
			const channels = inputs[0];
			if (channels && channels.length > 0) {
				let mono = channels[0];
				if (channels.length > 1) {
					mono = new Float32Array(mono.length);
					for (const c of channels) for (let i = 0; i < c.length; i++) mono[i] += c[i] / channels.length;
				}
				this.chunker.push(this.resampler.push(mono));
			}
			return true;
		}
	});
}

if (typeof module !== "undefined") {
	module.exports = { Resampler, Chunker };
}
