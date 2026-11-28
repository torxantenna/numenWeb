//go:build js && wasm

// Command poc is the WebAssembly proof of concept for the Numen web demo.
//
// It runs audio through Numen's recognizer (git.sr.ht/~geb/numen/vox) the same
// way Numen's main loop does for ordinary command phrases: a grammar of the
// phrases, keyphrase splitting, three alternatives, 4096-byte chunks, and
// carrying the trailing audio over after each command. Transcription, noises
// and actually performing the actions are left out.
//
// The JavaScript side (loader.js) sets the global `numenPoc` before starting
// this program:
//
//	numenPoc = {
//	  model:   "/model",      // model directory in the Emscripten filesystem
//	  phrases: "...",         // contents of a .phrases file
//	  audio:   Uint8Array,    // 16 kHz, 16-bit, mono PCM (a WAV file is fine)
//	  emit:    (phrase, action) => {},
//	}
package main

import (
	"bufio"
	"bytes"
	"io"
	"strings"
	"syscall/js"

	"git.sr.ht/~geb/numen/vox"
)

// parsePhrases reads "phrase: action" lines. It is a cut-down version of
// parseFiles in numen.go, which can't be imported because it is in package main.
func parsePhrases(text string) map[string]string {
	actions := make(map[string]string)
	sc := bufio.NewScanner(strings.NewReader(text))
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || line[0] == '#' {
			continue
		}
		phrase, action, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		actions[strings.Join(strings.Fields(phrase), " ")] = strings.TrimSpace(action)
	}
	return actions
}

func main() {
	cfg := js.Global().Get("numenPoc")
	emit := func(phrase, action string) {
		cfg.Call("emit", phrase, action)
	}

	audio := make([]byte, cfg.Get("audio").Get("length").Int())
	js.CopyBytesToGo(audio, cfg.Get("audio"))

	actions := parsePhrases(cfg.Get("phrases").String())
	phrases := make([]string, 0, len(actions))
	for p := range actions {
		phrases = append(phrases, p)
	}

	model, err := vox.NewModel(cfg.Get("model").String())
	if err != nil {
		panic(err)
	}
	defer model.Free()

	// Configured as in numen.go.
	rec, err := vox.NewRecognizer(model, 16000, 16, phrases)
	if err != nil {
		panic(err)
	}
	defer rec.Free()
	rec.SetWords(true)
	rec.SetKeyphrases(true)
	rec.SetMaxAlternatives(3)

	r := bytes.NewReader(audio)
	for {
		chunk := make([]byte, 4096)
		if _, err := io.ReadFull(r, chunk); err != nil {
			// Like numen.go, which drops a final partial chunk (see its TODO).
			break
		}
		finalized, err := rec.Accept(chunk)
		if err != nil {
			panic(err)
		}
		if !finalized {
			continue
		}
		for _, result := range rec.FinalResults() {
			if result.Text == "" || !result.Valid {
				continue
			}
			for _, p := range result.Phrases {
				emit(p.Text, actions[p.Text])
			}
			// Carry the trailing audio over, as do() in numen.go does.
			last := result.Phrases[len(result.Phrases)-1]
			if _, err := rec.Accept(rec.Audio[last.End:]); err != nil {
				panic(err)
			}
			break
		}
	}
}
