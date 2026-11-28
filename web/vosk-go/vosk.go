//go:build js && wasm

// Package vosk has the same API as github.com/alphacep/vosk-api/go, the cgo
// binding that Numen uses, but calls an Emscripten build of libvosk instead.
//
// The Emscripten module must be instantiated before Go starts, and stored as
// the JavaScript global `voskModule` (see ../vosk-wasm/build.sh for the exported
// functions). Both modules have to run in the same JavaScript thread, normally a
// Web Worker, so these calls are synchronous like their cgo counterparts.
package vosk

import "syscall/js"

var module js.Value

func m() js.Value {
	if module.IsUndefined() {
		module = js.Global().Get("voskModule")
		if module.IsUndefined() || module.IsNull() {
			panic("vosk: the global voskModule (the Emscripten build of libvosk) is not set")
		}
	}
	return module
}

// A pointer into the Emscripten module's memory.
type ptr = int

func call(name string, args ...any) js.Value {
	return m().Call(name, args...)
}

func cString(s string) ptr {
	return call("stringToNewUTF8", s).Int()
}

func free(p ptr) {
	call("_free", p)
}

func goString(p ptr) string {
	if p == 0 {
		return ""
	}
	return call("UTF8ToString", p).String()
}

// VoskModel contains a reference to the C VoskModel
type VoskModel struct {
	model ptr
}

// NewModel creates a new VoskModel instance. modelPath is a directory in the
// Emscripten module's filesystem.
func NewModel(modelPath string) (*VoskModel, error) {
	cpath := cString(modelPath)
	defer free(cpath)
	return &VoskModel{model: call("_vosk_model_new", cpath).Int()}, nil
}

func (m *VoskModel) Free() {
	call("_vosk_model_free", m.model)
}

// FindWord checks if a word can be recognized by the model.
// Returns the word symbol if the word exists inside the model or
// -1 otherwise.
func (m *VoskModel) FindWord(word string) int {
	cword := cString(word)
	defer free(cword)
	return call("_vosk_model_find_word", m.model, cword).Int()
}

// VoskRecognizer contains a reference to the C VoskRecognizer
type VoskRecognizer struct {
	rec ptr
}

func (r *VoskRecognizer) Free() {
	call("_vosk_recognizer_free", r.rec)
}

// NewRecognizer creates a new VoskRecognizer instance
func NewRecognizer(model *VoskModel, sampleRate float64) (*VoskRecognizer, error) {
	return &VoskRecognizer{call("_vosk_recognizer_new", model.model, sampleRate).Int()}, nil
}

// NewRecognizerGrm creates a new VoskRecognizer instance with the phrase list.
func NewRecognizerGrm(model *VoskModel, sampleRate float64, grammar string) (*VoskRecognizer, error) {
	cgrammar := cString(grammar)
	defer free(cgrammar)
	return &VoskRecognizer{call("_vosk_recognizer_new_grm", model.model, sampleRate, cgrammar).Int()}, nil
}

// SetGrm sets which phrases to recognize on an already initialized recognizer.
func (r *VoskRecognizer) SetGrm(grammar string) {
	cgrammar := cString(grammar)
	defer free(cgrammar)
	call("_vosk_recognizer_set_grm", r.rec, cgrammar)
}

// SetMaxAlternatives configures the recognizer to output n-best results.
func (r *VoskRecognizer) SetMaxAlternatives(maxAlternatives int) {
	call("_vosk_recognizer_set_max_alternatives", r.rec, maxAlternatives)
}

// SetWords enables words with times in the ouput.
func (r *VoskRecognizer) SetWords(words int) {
	call("_vosk_recognizer_set_words", r.rec, words)
}

// SetPartialWords enables words with times in the partial ouput.
func (r *VoskRecognizer) SetPartialWords(words int) {
	call("_vosk_recognizer_set_partial_words", r.rec, words)
}

// AcceptWaveform accepts and processes a new chunk of the voice data.
func (r *VoskRecognizer) AcceptWaveform(buffer []byte) int {
	n := len(buffer)
	p := call("_malloc", n).Int()
	defer free(p)
	// HEAPU8 is replaced whenever the module's memory grows, so get it afresh.
	js.CopyBytesToJS(m().Get("HEAPU8").Call("subarray", p, p+n), buffer)
	return call("_vosk_recognizer_accept_waveform", r.rec, p, n).Int()
}

// Result returns a speech recognition result.
func (r *VoskRecognizer) Result() string {
	return goString(call("_vosk_recognizer_result", r.rec).Int())
}

// PartialResult returns a partial speech recognition result.
func (r *VoskRecognizer) PartialResult() string {
	return goString(call("_vosk_recognizer_partial_result", r.rec).Int())
}

// FinalResult returns a speech recognition result. Same as result, but doesn't wait
// for silence.
func (r *VoskRecognizer) FinalResult() string {
	return goString(call("_vosk_recognizer_final_result", r.rec).Int())
}

// Reset resets the recognizer.
func (r *VoskRecognizer) Reset() {
	call("_vosk_recognizer_reset", r.rec)
}

// SetLogLevel sets the log level for Kaldi messages.
// vox calls this from an init function, which is why voskModule has to be set
// before the Go program starts.
func SetLogLevel(logLevel int) {
	call("_vosk_set_log_level", logLevel)
}
