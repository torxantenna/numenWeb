---
license: agpl-3.0
language:
- en
tags:
- kaldi
- kaldi-active-grammar
- speech-recognition
- dragonfly
- caster
---

# kaldi_model_daanzu_20211030-smalllm, prepared for Caster in a web browser

[kaldi-active-grammar](https://github.com/daanzu/kaldi-active-grammar) (KAG)
is the Kaldi speech recognition engine behind
[Dragonfly](https://github.com/dictation-toolbox/dragonfly)'s Kaldi engine,
which [Caster](https://github.com/dictation-toolbox/Caster) uses on Linux.
`kaldi_model_daanzu_20211030-smalllm` is the smallest of the English models
that David Zurow (daanzu), KAG's author, released for it.

This repository holds that model, unchanged, and files made from it to run
Caster in a web browser, with Caster, Dragonfly and KAG compiled to
WebAssembly. That's done by
[caster-web](https://github.com/torxantenna/numenWeb/tree/@COMMIT@/caster-web),
which built these files at commit `@COMMIT@`.

| Path | |
|---|---|
| `kaldi_model_daanzu_20211030-smalllm.zip` | daanzu's model, unchanged, as released with [KAG v3.0.0](https://github.com/daanzu/kaldi-active-grammar/releases/tag/v3.0.0) (SHA-256 `bc7a8268438356da22cc640f8c5b301dedfb1b00b363a8572eebfcfbf227ed3d`) |
| `browser/kaldi_model.tar.br` | The model files KAG reads, prepared for the browser, but for the dictation graph |
| `browser/Dictation-pruned-*.fst.br` | Smaller dictation graphs, made from the model's own language model, for the browser to choose from |
| `SHA256SUMS` | The files' SHA-256 checksums |

`browser/`'s files are compressed with [Brotli](https://github.com/google/brotli).

## `browser/kaldi_model.tar.br`

It unpacks to `kaldi_model/`, a model directory as KAG expects, without
`Dictation.fst`: the page adds the dictation graph the user chooses.

| Files | Where they come from |
|---|---|
| `tree`, `phones.txt`, `nonterminals.txt`, `disambig.int`, `wdisambig_phones.int`, `wdisambig_words.int`, `left_context_phones.txt`, `words.base.txt`, `KAG_VERSION`, `conf/`, `ivector_extractor/`, `LICENSE.txt`, `AUTHORS.txt` | The model, unchanged |
| `final.mdl` | The model's acoustic model, without the part of the network that is only used in training (the `output-xent` output), removed with Kaldi's `nnet3-am-copy`: 70.6 MB becomes 63.8 MB. It recognizes the same words; its scores differ around the seventh significant digit, from float rounding. |
| `user_lexicon.txt` | Pronunciations for the 54 words in Caster's default grammars that the model's lexicon lacks, such as "brov" and "stoosh". KAG generates them with [g2p_en](https://github.com/Kyubyong/g2p) when native Caster first starts, and saves them here; this one was made the same way, by native Caster. |
| `words.txt`, `align_lexicon.int`, `lexiconp_disambig.txt`, `L_disambig.fst` | The model's lexicon with those words, rebuilt by KAG from the model's `*.base*` files and `user_lexicon.txt`, as native Caster does |
| `cache/*.fst` | Caster's grammars compiled by KAG, with Dragonfly's recognition observer's grammar and KAG's top-level graph, so the browser needn't compile them |
| `file_cache.json` | KAG's record of the files' checksums, which lets it use the cache |

Left out, since KAG doesn't read them, or only to rebuild the lexicon:
`Dictation.fst`, `G.fst`, `lexicon.txt`, `lexiconp.txt`, `*.nonterm.*`,
the `*.base*` files but `words.base.txt`, and `g2p/`.

## The dictation graphs

Caster's rules have slots for free text, as in "say …", which types what
follows. KAG recognizes those with the model's dictation graph,
`Dictation.fst`: 679 MB, or 237 MB with gzip, too much to download on each
visit. daanzu compiled it from the model's language model, `G.fst`, a trigram
model of 136,396 words. Commands don't use it, so it doesn't change them.

The graphs here are compiled the same way, with KAG, from pruned copies of
that language model:

1. **Renormalized.** OpenGrm's pruning needs a normalized model, and
   `G.fst` isn't one: its unigram probabilities add up to 0.835, and about 1%
   of its states fall short too. Each back-off weight is recomputed so that
   its state's probabilities add up to 1, and the unigrams are scaled, as
   SRILM's `-renorm` does; no n-gram's probability changes otherwise. The
   start of a sentence gets a back-off with probability e⁻⁹⁹, as OpenGrm needs
   every other state to back off. Compiled without pruning, the renormalized
   model changed one recognition in 100 in a native test.
2. **Pruned**, with [OpenGrm NGram](https://www.opengrm.org)'s `ngramshrink`
   (relative entropy, threshold θ). Every word stays; the least informative
   bigrams and trigrams go.

| Dictation graph | Bigrams | Trigrams | Size | With Brotli | Word error rate, ryan | Word error rate, lessac | Memory |
|---|---|---|---|---|---|---|---|
| The model's own (`Dictation.fst`) | 4,275,332 | 3,906,726 | 679 MB | (only in the zip) | 3.2% | 1.0% | 1,130 MB |
| Pruned, θ = 1e-7 (`Dictation-pruned-1e-7.fst.br`) | 1,747,072 | 673,263 | 244 MB | 54 MB | 3.2% | 2.9% | 700 MB |
| Pruned, θ = 3e-7 (`Dictation-pruned-3e-7.fst.br`) | 737,137 | 223,521 | 114 MB | 24 MB | 6.1% | 4.9% | 540 MB |

Every graph has the same 136,396 words. Memory is the WebAssembly heap after
starting Caster.

The word error rates are from the WebAssembly build, on 50 everyday
sentences after "say", synthesized with two
[Piper](https://github.com/rhasspy/piper) voices, `en_US-ryan-low` and
`en_US-lessac-medium`, without their random variation (caster-web's
`test/dictation.sh`). Synthesized speech is
cleaner than a person at a microphone, so expect higher error rates in use;
what they show is how the graphs compare.

## Licences and credits

The model is by David Zurow, licensed under the AGPL-3.0 (`LICENSE.txt`, in
the zip and in `browser/kaldi_model.tar.br`), and so are these files made from
it. They were made with KAG (AGPL-3.0), Kaldi (Apache-2.0), OpenFST and
OpenGrm NGram (Apache-2.0), and g2p_en (Apache-2.0), whose model is trained
on the CMU Pronouncing Dictionary. The compiled grammars are Caster's
(LGPL-3.0) and Dragonfly's (LGPL-3.0+).
