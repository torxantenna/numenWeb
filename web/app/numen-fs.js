// A Node-style `fs` object for Go programs compiled with GOOS=js, backed by the
// Emscripten filesystem of the Vosk module, so that numen and Vosk see the same
// files (the model, the phrase files, numen's state files).
//
// It also provides special files, which take the place of the processes and
// devices numen uses on Linux:
//
// - sources, which numen reads and the page writes to (the microphone, and
//   named pipes such as numen's control pipe). Reading blocks until the page
//   writes something, or ends the source.
// - sinks, which numen writes to and the page reads (dotool, the phrase log).
//
// Go's runtime calls these functions with Node-style callbacks; see
// $GOROOT/src/syscall/fs_js.go for the subset it uses.

"use strict";

// Emscripten reports WASI errno numbers; Go wants the names.
const ERRNO_NAMES = ["", "E2BIG", "EACCES", "EADDRINUSE", "EADDRNOTAVAIL",
	"EAFNOSUPPORT", "EAGAIN", "EALREADY", "EBADF", "EBADMSG", "EBUSY",
	"ECANCELED", "ECHILD", "ECONNABORTED", "ECONNREFUSED", "ECONNRESET",
	"EDEADLK", "EDESTADDRREQ", "EDOM", "EDQUOT", "EEXIST", "EFAULT", "EFBIG",
	"EHOSTUNREACH", "EIDRM", "EILSEQ", "EINPROGRESS", "EINTR", "EINVAL", "EIO",
	"EISCONN", "EISDIR", "ELOOP", "EMFILE", "EMLINK", "EMSGSIZE", "EMULTIHOP",
	"ENAMETOOLONG", "ENETDOWN", "ENETRESET", "ENETUNREACH", "ENFILE", "ENOBUFS",
	"ENODEV", "ENOENT", "ENOEXEC", "ENOLCK", "ENOLINK", "ENOMEM", "ENOMSG",
	"ENOPROTOOPT", "ENOSPC", "ENOSYS", "ENOTCONN", "ENOTDIR", "ENOTEMPTY",
	"ENOTRECOVERABLE", "ENOTSOCK", "ENOTSUP", "ENOTTY", "ENXIO", "EOVERFLOW",
	"EOWNERDEAD", "EPERM", "EPIPE", "EPROTO", "EPROTONOSUPPORT", "EPROTOTYPE",
	"ERANGE", "EROFS", "ESPIPE", "ESRCH", "ESTALE", "ETIMEDOUT", "ETXTBSY", "EXDEV"];

function fsError(code) {
	const err = new Error(code);
	err.code = code;
	return err;
}

function toFsError(e) {
	if (e && e.code) return e;
	if (e && typeof e.errno === "number") return fsError(ERRNO_NAMES[e.errno] || "EIO");
	return fsError("EIO");
}

const S_IFCHR = 0o020000;
const S_IFIFO = 0o010000;

function toStat(s) {
	const ms = (t) => (t instanceof Date ? t.getTime() : Number(t) || 0);
	const mode = s.mode;
	return {
		dev: s.dev, ino: s.ino, mode, nlink: s.nlink, uid: s.uid, gid: s.gid,
		rdev: s.rdev, size: s.size, blksize: s.blksize, blocks: s.blocks,
		atimeMs: ms(s.atime), mtimeMs: ms(s.mtime), ctimeMs: ms(s.ctime),
		isDirectory: () => (mode & 0o170000) === 0o040000,
	};
}

// A stream of bytes that numen reads, fed by the page.
class Source {
	constructor(type) {
		this.type = type; // S_IFCHR or S_IFIFO
		this.chunks = [];
		this.waiting = [];
		this.ended = false;
		this.onFirstRead = null;
	}
	push(bytes) {
		if (this.ended || bytes.length === 0) return;
		this.chunks.push(bytes);
		this._serve();
	}
	end() {
		this.ended = true;
		this._serve();
	}
	read(buffer, offset, length, cb) {
		if (this.onFirstRead) {
			const f = this.onFirstRead;
			this.onFirstRead = null;
			f();
		}
		this.waiting.push({ buffer, offset, length, cb });
		this._serve();
	}
	_serve() {
		while (this.waiting.length > 0 && (this.chunks.length > 0 || this.ended)) {
			const r = this.waiting.shift();
			let n = 0;
			while (n < r.length && this.chunks.length > 0) {
				const c = this.chunks[0];
				const k = Math.min(c.length, r.length - n);
				r.buffer.set(c.subarray(0, k), r.offset + n);
				n += k;
				if (k === c.length) this.chunks.shift();
				else this.chunks[0] = c.subarray(k);
			}
			r.cb(null, n); // n === 0 means end of file
		}
	}
}

// Somewhere numen writes to, read by the page.
class Sink {
	constructor(onWrite) {
		this.type = S_IFCHR;
		this.onWrite = onWrite;
	}
}

// Calls onLine for each complete line of text written.
function lineDecoder(onLine) {
	const decoder = new TextDecoder();
	let partial = "";
	return (bytes) => {
		partial += decoder.decode(bytes, { stream: true });
		let i;
		while ((i = partial.indexOf("\n")) >= 0) {
			onLine(partial.slice(0, i));
			partial = partial.slice(i + 1);
		}
	};
}

function createNumenFS(FS, { stdout = () => {}, stderr = () => {} } = {}) {
	const special = new Map(); // path -> Source or Sink
	const openSpecial = new Map(); // fd -> Source or Sink
	let nextSpecialFd = 1 << 20;
	const output = { 1: lineDecoder(stdout), 2: lineDecoder(stderr) };

	const getStream = (fd) => {
		const s = (FS.getStreamChecked || FS.getStream)(fd);
		if (!s) throw fsError("EBADF");
		return s;
	};
	const specialStat = (dev) => toStat({
		dev: 0, ino: 0, mode: dev.type | 0o666, nlink: 1, uid: 0, gid: 0, rdev: 0,
		size: 0, blksize: 4096, blocks: 0, atime: 0, mtime: 0, ctime: 0,
	});

	// The Node-style calls Go makes. Each runs synchronously and calls back,
	// except reads from a Source, which call back once there is data.
	const ops = {
		open(path, flags, mode) {
			const dev = special.get(path);
			if (dev) {
				const fd = nextSpecialFd++;
				openSpecial.set(fd, dev);
				return fd;
			}
			return FS.open(path, flags, mode).fd;
		},
		close(fd) {
			if (openSpecial.delete(fd)) return;
			FS.close(getStream(fd));
		},
		write(fd, buffer, offset, length, position) {
			const bytes = buffer.subarray(offset, offset + length);
			if (output[fd]) {
				output[fd](bytes);
				return length;
			}
			const dev = openSpecial.get(fd);
			if (dev instanceof Sink) {
				dev.onWrite(bytes.slice());
				return length;
			}
			if (dev) throw fsError("EBADF");
			return FS.write(getStream(fd), buffer, offset, length, position ?? undefined);
		},
		fstat(fd) {
			const dev = openSpecial.get(fd);
			if (dev) return specialStat(dev);
			if (fd <= 2) return specialStat({ type: S_IFCHR });
			return toStat(FS.fstat(fd));
		},
		stat(path) {
			const dev = special.get(path);
			return dev ? specialStat(dev) : toStat(FS.stat(path));
		},
		lstat(path) {
			const dev = special.get(path);
			return dev ? specialStat(dev) : toStat(FS.lstat(path));
		},
		readdir(path) {
			const names = FS.readdir(path).filter((n) => n !== "." && n !== "..");
			const prefix = path.endsWith("/") ? path : path + "/";
			for (const p of special.keys()) {
				if (p.startsWith(prefix) && !p.slice(prefix.length).includes("/")) names.push(p.slice(prefix.length));
			}
			return [...new Set(names)];
		},
		mkdir(path, mode) { FS.mkdir(path, mode); },
		rmdir(path) { FS.rmdir(path); },
		unlink(path) {
			if (special.delete(path)) return;
			FS.unlink(path);
		},
		rename(from, to) { FS.rename(from, to); },
		chmod(path, mode) { FS.chmod(path, mode); },
		fchmod(fd, mode) { FS.fchmod(fd, mode); },
		chown() {},
		fchown() {},
		lchown() {},
		utimes(path, atime, mtime) { FS.utime(path, atime * 1000, mtime * 1000); },
		truncate(path, length) { FS.truncate(path, length); },
		ftruncate(fd, length) { FS.ftruncate(fd, length); },
		readlink(path) { return FS.readlink(path); },
		link() { throw fsError("ENOSYS"); },
		symlink(target, path) { FS.symlink(target, path); },
		fsync() {},
	};

	const fs = {
		constants: {
			O_WRONLY: 1, O_RDWR: 2, O_CREAT: 0o100, O_EXCL: 0o200,
			O_TRUNC: 0o1000, O_APPEND: 0o2000, O_DIRECTORY: 0o200000,
		},
		// read is separate because a Source can't answer immediately.
		read(fd, buffer, offset, length, position, cb) {
			const dev = openSpecial.get(fd);
			if (dev instanceof Source) {
				dev.read(buffer, offset, length, cb);
				return;
			}
			try {
				if (dev) throw fsError("EBADF");
				cb(null, FS.read(getStream(fd), buffer, offset, length, position ?? undefined));
			} catch (e) {
				cb(toFsError(e));
			}
		},
		// Used by the Go runtime for panics and println.
		writeSync(fd, buffer) {
			if (output[fd]) output[fd](buffer);
			return buffer.length;
		},
		// Used by numen's sys_js.go in place of syscall.Mkfifo.
		mkfifoSync(path) {
			if (special.has(path) || FS.analyzePath(path).exists) return "file exists: " + path;
			special.set(path, new Source(S_IFIFO));
			return null;
		},

		// For the page:

		// Adds a special file numen reads; returns { push(Uint8Array), end() }.
		addSource(path) {
			const s = new Source(S_IFCHR);
			special.set(path, s);
			return s;
		},
		// Adds a special file numen writes to; onLine gets each line.
		addLineSink(path, onLine) {
			special.set(path, new Sink(lineDecoder(onLine)));
		},
		// Writes to a named pipe numen created, if it exists (like numenc).
		writeFifo(path, text) {
			const s = special.get(path);
			if (!(s instanceof Source) || s.type !== S_IFIFO) return false;
			s.push(new TextEncoder().encode(text));
			return true;
		},
	};
	for (const [name, op] of Object.entries(ops)) {
		fs[name] = (...args) => {
			const cb = args.pop();
			let result;
			try {
				result = op(...args);
			} catch (e) {
				cb(toFsError(e));
				return;
			}
			cb(null, result);
		};
	}
	return fs;
}

if (typeof module !== "undefined") {
	module.exports = { createNumenFS, lineDecoder };
}
