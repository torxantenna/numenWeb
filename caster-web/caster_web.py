"""
Runs Caster under Pyodide (Python compiled to WebAssembly).

Caster, Dragonfly and kaldi-active-grammar (KAG) run as they are, apart from
the patches in patches/. This module provides what a browser lacks, in the
places where they expect it:

- **Keyboard.** Dragonfly's web keyboard (patches/dragonfly-web.patch) passes
  key events to a handler, so the page can show them.
- **Microphone.** Dragonfly imports ``sounddevice`` (PortAudio) for its
  microphone class. A stand-in module satisfies the import, and :func:`listen`
  runs Dragonfly's voice activity detection and recognition loop on audio the
  page provides instead.
- **Threads.** Pyodide has none. KAG compiles grammars with a thread pool,
  which runs its tasks one after the other here instead. Dragonfly's text
  engine runs timers on a thread, so here it runs them the way the Kaldi engine
  does, from its recognition loop.
- **Other processes.** Caster's HUD is a separate Qt program that Caster
  talks to over XML-RPC, and starts at load. Here Caster's messages go to a
  handler instead, so the page can show them.
- **pip.** Caster checks that its dependencies are installed with pip, and
  waits 10 seconds after warning that they aren't. Here that check is skipped.

Usage::

    import caster_web
    engine = caster_web.start("kaldi", on_keys=..., on_print=...,
                              model_dir="/model")
    caster_web.listen(engine, read_block)  # doesn't return
"""

import concurrent.futures
import os
import sys
import types


class _SequentialExecutor(object):
    """Stands in for ThreadPoolExecutor: runs each task when it is mapped."""

    def __init__(self, *args, **kwargs):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def map(self, fn, *iterables):
        return list(map(fn, *iterables))


def _prepare():
    sys.modules.setdefault("sounddevice", types.ModuleType("sounddevice"))
    concurrent.futures.ThreadPoolExecutor = _SequentialExecutor


def _get_engine(name, **options):
    from dragonfly import get_engine
    if name == "text":
        engine = get_engine("text")
        from dragonfly.engines.base.timer import (DelegateTimerManager,
                                                  DelegateTimerManagerInterface)
        engine.__class__ = type("WebTextInputEngine",
                                (type(engine), DelegateTimerManagerInterface), {})
        DelegateTimerManagerInterface.__init__(engine)
        engine._timer_manager = DelegateTimerManager(0.02, engine)
        return engine
    if name == "kaldi":
        # Audio comes from the page, not from Dragonfly's microphone class.
        options.setdefault("audio_input_device", False)
        # Generating pronunciations for words missing from the model's
        # lexicon needs g2p_en, which isn't installed here.
        options.setdefault("auto_add_to_user_lexicon", False)
        return get_engine("kaldi", **options)
    raise ValueError("unsupported engine: %r" % (name,))


def start(engine_name, on_keys, on_print, on_heard=None, caster_dir="/python/Caster",
          **options):
    """
    Connects the Dragonfly engine *engine_name* ("kaldi" or "text") with
    *options*, then loads Caster from *caster_dir*, as its ``_caster.py`` does
    when Dragonfly's loader runs it. Returns the engine.

    *on_keys* is called with each list of ``(key, down, timeout)`` key events,
    and *on_print* with each message Caster would show in its HUD. If given,
    *on_heard* is called with the words of each recognition, or None when the
    engine heard speech that matched nothing. (Dragonfly implements this with
    a grammar of its own, so it's registered here, before the grammars are
    compiled.)
    """
    _prepare()
    from dragonfly.actions.keyboard import Keyboard
    Keyboard.handler = staticmethod(on_keys)

    engine = _get_engine(engine_name, **options)
    engine.connect()

    sys.path.insert(0, caster_dir)
    os.chdir(caster_dir)
    from castervoice.asynch import hud_support
    from castervoice.lib import printer

    class PageMessageHandler(printer.BaseMessageHandler):
        def handle_message(self, items):
            for item in items:
                on_print(str(item))

    hud_support.start_hud = lambda: None
    hud_support.HudPrintMessageHandler = PageMessageHandler
    # Caster checks that its pip packages are installed, and if any aren't,
    # says so and waits 10 seconds for you to read it. Here they're loaded
    # from source instead, and Caster runs without the optional ones.
    from castervoice.lib.ctrl import dependencies
    dependencies.DependencyMan.initialize = lambda self: None

    import _caster  # noqa: F401 (loading it starts Caster)
    if on_heard is not None:
        from dragonfly import RecognitionObserver

        class Observer(RecognitionObserver):
            def on_recognition(self, words, results=None):
                on_heard(list(words))

            def on_failure(self, results=None):
                on_heard(None)

        engine._caster_web_observer = Observer()  # keep it alive
        engine._caster_web_observer.register()
    if engine_name == "kaldi":
        engine.prepare_for_recognition()  # compile the grammars now
    return engine


def listen(engine, read_block):
    """
    Runs the Kaldi engine's recognition loop, as Dragonfly does when it reads
    the microphone, but on audio from *read_block*, until that ends.

    *read_block* returns the next block of audio, 10 ms of 16 kHz 16-bit
    mono samples (exactly 320 bytes, as Dragonfly's microphone class reads),
    as bytes or a bytes-like object; None if there isn't one yet; or an empty
    one when the audio has ended. It may wait a little for a block, but not much longer
    than a block lasts: the loop also runs Dragonfly's timers.

    The blocks go through Dragonfly's own voice activity detection
    (``VADAudio.vad_collector``, with WebRTC's detector), with the engine's
    settings, as ``KaldiEngine.connect()`` sets it up for the microphone.
    """
    import webrtcvad
    from dragonfly.engines.backend_kaldi.audio import VADAudio

    class PageAudio(VADAudio):
        """Dragonfly's microphone class, reading from the page."""

        def __init__(self, aggressiveness):
            # MicAudio's __init__ would open a PortAudio stream.
            self.vad = webrtcvad.Vad(aggressiveness)

        def read(self, nowait=False):
            block = read_block()
            if block is None:
                return False  # what MicAudio.read returns when it has none yet
            block = block if isinstance(block, bytes) else bytes(block)
            return block or None  # None: MicAudio.read's "we are done"

        def reconnect(self):
            pass

    options = engine._options
    audio = PageAudio(options["vad_aggressiveness"])
    blocks = audio.vad_collector(
        nowait=True,
        start_window_ms=options["vad_padding_start_ms"],
        end_window_ms=options["vad_padding_end_ms"],
        complex_end_window_ms=options["vad_complex_padding_end_ms"],
    )
    engine.do_recognition(audio_iter=blocks)


def key_names(events):
    """
    Describes key events as xdotool/dotool-style commands, for display:
    ``type hello`` for a run of characters, ``key ctrl+c`` for others.
    """
    from dragonfly.actions.keyboard._x11_base import KEY_TRANSLATION
    chars = {name: char for (char, name) in KEY_TRANSLATION.items() if len(char) == 1}
    out, text, held = [], [], []

    def flush():
        if text:
            out.append("type " + "".join(text))
            del text[:]

    names = {"Control_L": "ctrl", "Shift_L": "shift", "Alt_L": "alt",
             "Super_L": "super", "Control_R": "ctrl", "Shift_R": "shift",
             "Alt_R": "alt", "Super_R": "super"}
    for (key, down, _timeout) in events:
        char = chars.get(key)
        if len(key) > 1 and key[0] == "U":  # U followed by a hex code point
            try:
                char = chr(int(key[1:], 16))
            except ValueError:
                pass
        if key in names:
            if down:
                held.append(names[key])
            elif names[key] in held:
                held.remove(names[key])
            continue
        if not down:
            continue
        if char is not None and not held:
            text.append(char)
            continue
        flush()
        out.append("key " + "+".join(held + [char if char is not None else key]))
    flush()
    return out
