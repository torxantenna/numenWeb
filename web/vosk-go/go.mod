// A stand-in for github.com/alphacep/vosk-api/go that runs under
// GOOS=js GOARCH=wasm. Instead of cgo, it calls the Vosk C API exported by an
// Emscripten build of libvosk (see ../vosk-wasm). Builds that target the browser
// pick it up with:
//
//	replace github.com/alphacep/vosk-api/go => ../vosk-go
module github.com/alphacep/vosk-api/go

go 1.19
