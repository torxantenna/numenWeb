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
- **Windows and the clipboard.** Dragonfly has a stand-in for the window in
  front where it doesn't know the platform. Here its title and executable come
  from a "desk", so that Caster's application-specific rules are active when
  the page's imitation application is in front, and so does the clipboard.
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
                              model_dir="/model", app_rules=["ChromeRule"],
                              desk=desk)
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


class Desk(object):
    """
    What Caster can see of the applications on the page: which one is in front,
    and the clipboard. This one has no applications, and a clipboard that only
    Caster uses; the page supplies one with the same methods.
    """

    def __init__(self):
        self._clipboard = ""

    def foreground(self):
        """The ``(executable, title)`` of the window in front, or empty strings."""
        return ("", "")

    def get_clipboard(self):
        return self._clipboard

    def set_clipboard(self, text):
        self._clipboard = text


def _prepare(desk):
    sys.modules.setdefault("sounddevice", types.ModuleType("sounddevice"))
    concurrent.futures.ThreadPoolExecutor = _SequentialExecutor
    # Dragonfly's clipboard uses pyperclip (patches/dragonfly-web.patch).
    import pyperclip
    pyperclip.paste = desk.get_clipboard
    pyperclip.copy = desk.set_clipboard
    # Dragonfly reads the window in front at the start of each utterance, to
    # decide which rules are active.
    from dragonfly.windows.fake_window import FakeWindow
    FakeWindow._get_window_module = lambda self: desk.foreground()[0]
    FakeWindow._get_window_text = lambda self: desk.foreground()[1]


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
          app_rules=(), desk=None, **options):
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

    *app_rules* are the class names of rules to enable besides Caster's
    defaults, such as "ChromeRule". They're only active while the application
    they're for is in front, which *desk* says (see :class:`Desk`).
    """
    _prepare(desk or Desk())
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

    # The rules Caster enables when it has no settings yet, as here.
    from castervoice.lib import const
    const.CORE.extend(rule for rule in app_rules if rule not in const.CORE)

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


_MODIFIERS = {"Control_L": "ctrl", "Shift_L": "shift", "Alt_L": "alt",
              "Super_L": "super", "Control_R": "ctrl", "Shift_R": "shift",
              "Alt_R": "alt", "Super_R": "super"}


def key_chords(events):
    """
    Turns key events into the keys pressed, each with the modifiers held:
    ``{"key": "c", "text": True, "mods": ["ctrl"]}``. *key* is a character if
    the key types one (*text*), otherwise its X11 name, such as ``Return``.
    """
    from dragonfly.actions.keyboard._x11_base import KEY_TRANSLATION
    chars = {name: char for (char, name) in KEY_TRANSLATION.items() if len(char) == 1}
    chords, held = [], []
    for (key, down, _timeout) in events:
        if key in _MODIFIERS:
            if down:
                held.append(_MODIFIERS[key])
            elif _MODIFIERS[key] in held:
                held.remove(_MODIFIERS[key])
            continue
        if not down:
            continue
        char = chars.get(key)
        if len(key) > 1 and key[0] == "U":  # U followed by a hex code point
            try:
                char = chr(int(key[1:], 16))
            except ValueError:
                pass
        chords.append({"key": key if char is None else char,
                       "text": char is not None, "mods": list(held)})
    return chords


def key_names(chords):
    """
    Describes :func:`key_chords`' keys as xdotool/dotool-style commands, for
    display: ``type hello`` for a run of characters, ``key ctrl+c`` for others.
    """
    out, text = [], []

    def flush():
        if text:
            out.append("type " + "".join(text))
            del text[:]

    for chord in chords:
        if chord["text"] and not chord["mods"]:
            text.append(chord["key"])
            continue
        flush()
        out.append("key " + "+".join(chord["mods"] + [chord["key"]]))
    flush()
    return out
