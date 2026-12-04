"""
Prepares a back-off n-gram model in OpenGrm's format for OpenGrm's pruning
(ngramshrink), which needs a well-formed, normalized model:

    python3 ngramrenorm.py IN.fst OUT.fst

IN.fst is a vector FST over the standard (tropical) semiring, with back-off
arcs labelled 0 (epsilon) and arcs sorted by input label. build-dictation.sh
makes it from the model's G.fst, whose back-off arcs Kaldi labels #0.

- OpenGrm needs every state but the unigram state to back off. In the
  model's G.fst the start state (the context of the start of a sentence)
  doesn't, so a sentence can only start with a word that follows <s> in the
  model. A back-off arc to the unigram state with weight 99 (probability
  e^-99) is added, which keeps that so in effect.
- The model isn't normalized: its unigram probabilities add up to 0.835, and
  about 1% of its states are short too. It's renormalized as SRILM's -renorm
  does: the unigram state's probabilities are scaled to sum to 1, and each
  other state's back-off weight is recomputed so that its distribution does,
  lowest order first. Explicit n-gram probabilities keep their values (the
  unigrams, their ratios). The start state's explicit probabilities are
  scaled instead, keeping its added back-off weight.
"""
import math
import struct
import sys

import numpy as np

START_BACKOFF_WEIGHT = 99.0
ARC = np.dtype([("i", "<i4"), ("o", "<i4"), ("w", "<f4"), ("n", "<i4")])
FST_MAGIC = 2125659606
SYMBOLS_MAGIC = 2125658996


def read(path):
    raw = open(path, "rb").read()
    pos = 0

    def take(fmt):
        nonlocal pos
        value = struct.unpack_from(fmt, raw, pos)[0]
        pos += struct.calcsize(fmt)
        return value

    def string():
        nonlocal pos
        n = take("<i")
        pos += n
        return raw[pos - n:pos].decode()

    if take("<i") != FST_MAGIC:
        raise SystemExit("%s: not an FST" % path)
    if (string(), string()) != ("vector", "standard"):
        raise SystemExit("%s: not a vector FST over the standard semiring" % path)
    take("<i")
    flags = take("<i")
    take("<q")
    start = take("<q")
    nstates = take("<q")
    take("<q")
    for bit in (1, 2):  # input, then output symbol table
        if flags & bit:
            if take("<i") != SYMBOLS_MAGIC:
                raise SystemExit("%s: bad symbol table" % path)
            string()
            take("<q")
            for _ in range(take("<q")):
                string()
                take("<q")
    header = raw[:pos]
    finals = np.zeros(nstates, np.float32)
    arcs = []
    for st in range(nstates):
        finals[st] = take("<f")
        n = take("<q")
        arcs.append(np.frombuffer(raw, dtype=ARC, count=n, offset=pos).copy())
        pos += 16 * n
    if pos != len(raw):
        raise SystemExit("%s: unexpected data at the end" % path)
    return header, start, finals, arcs


def write(path, header, finals, arcs):
    with open(path, "wb") as out:
        out.write(header)
        for st in range(len(arcs)):
            out.write(struct.pack("<fq", float(finals[st]), len(arcs[st])))
            out.write(arcs[st].tobytes())


def main(src, dst):
    header, start, finals, arcs = read(src)
    nstates = len(arcs)

    def backoff(st):
        """(back-off state, index of the back-off arc), or (-1, -1)."""
        k = np.nonzero(arcs[st]["i"] == 0)[0]
        return (int(arcs[st]["n"][k[0]]), int(k[0])) if len(k) else (-1, -1)

    targets = np.bincount([backoff(st)[0] for st in range(nstates) if backoff(st)[0] >= 0])
    unigram = int(targets.argmax())
    missing = [st for st in range(nstates) if backoff(st)[0] < 0 and st != unigram]
    if missing != [start] and missing != []:
        raise SystemExit("states other than the start state lack a back-off arc: %s" % missing[:10])
    if missing:
        new = np.array([(0, 0, START_BACKOFF_WEIGHT, unigram)], dtype=ARC)
        arcs[start] = np.concatenate([new, arcs[start]])  # label 0 sorts first
        print("added a back-off arc from the start state (%d) to the unigram state (%d)" % (start, unigram))

    def probs(st):
        a = arcs[st]
        words = a["i"] != 0
        return a["i"][words], np.exp(-a["w"][words].astype(np.float64))

    def p(st, words):
        """Probabilities of words (sorted labels) at state st, backing off."""
        labels, pr = probs(st)
        out = np.zeros(len(words))
        hit = np.zeros(len(words), bool)
        if len(labels):
            idx = np.clip(np.searchsorted(labels, words), 0, len(labels) - 1)
            hit = labels[idx] == words
            out[hit] = pr[idx[hit]]
        if (~hit).any():
            b, k = backoff(st)
            out[~hit] = math.exp(-float(arcs[st]["w"][k])) * p(b, words[~hit]) if b >= 0 else 0.0
        return out

    def pfinal(st):
        if finals[st] != np.inf:
            return math.exp(-float(finals[st]))
        b, k = backoff(st)
        return math.exp(-float(arcs[st]["w"][k])) * pfinal(b) if b >= 0 else 0.0

    order = np.zeros(nstates, int)
    order[unigram] = 1
    pending = [st for st in range(nstates) if st != unigram]
    while pending:  # a state's order is one more than its back-off state's
        rest = []
        for st in pending:
            b, _ = backoff(st)
            if order[b]:
                order[st] = order[b] + 1
            else:
                rest.append(st)
        if len(rest) == len(pending):
            raise SystemExit("back-off arcs form a cycle")
        pending = rest

    changed = 0
    for st in sorted(range(nstates), key=lambda s: order[s]):
        a = arcs[st]
        words = a["i"] != 0
        _, pr = probs(st)
        explicit = pr.sum() + (math.exp(-float(finals[st])) if finals[st] != np.inf else 0.0)
        b, k = backoff(st)
        if b < 0 or st == start:
            target = 1.0 if b < 0 else 1.0 - math.exp(-float(a["w"][k]))
            scale = target / explicit
            if abs(scale - 1) > 1e-6:
                a["w"][words] = (a["w"][words].astype(np.float64) - math.log(scale)).astype(np.float32)
                if finals[st] != np.inf:
                    finals[st] = np.float32(float(finals[st]) - math.log(scale))
                changed += 1
            continue
        lower = p(b, a["i"][words]).sum() + (pfinal(b) if finals[st] != np.inf else 0.0)
        if explicit >= 1.0 or lower >= 1.0:
            raise SystemExit("state %d: explicit mass %f, lower-order mass %f" % (st, explicit, lower))
        weight = np.float32(-math.log((1.0 - explicit) / (1.0 - lower)))
        if abs(float(weight) - float(a["w"][k])) > 1e-6:
            a["w"][k] = weight
            changed += 1
    counts = {int(o): int((order == o).sum()) for o in sorted(set(order))}
    print("states by order: %s; %d renormalized" % (counts, changed))
    write(dst, header, finals, arcs)


if __name__ == "__main__":
    main(*sys.argv[1:])
