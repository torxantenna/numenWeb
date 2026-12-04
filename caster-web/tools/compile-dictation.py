"""
Compiles a dictation graph from a language model, with KAG's own compiler, as
the model's Dictation.fst was:

    python compile-dictation.py MODEL_DIR TMP_DIR G.fst

It writes MODEL_DIR/Dictation.fst. Run it with KAG's native Linux build
(build-lexicon.sh's virtual environment).
"""
import logging
import sys
import time

from kaldi_active_grammar import Compiler

logging.basicConfig(level=logging.WARNING)
model_dir, tmp_dir, g = sys.argv[1:]
t = time.time()
Compiler(model_dir, tmp_dir).compile_agf_dictation_fst(g)
print("compiled %s in %.0f s" % (g, time.time() - t))
