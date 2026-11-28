module numenweb/poc

go 1.19

require git.sr.ht/~geb/numen v0.0.0

require (
	github.com/alphacep/vosk-api/go v0.3.46-0.20230429023501-12f29a3415e4 // indirect
	github.com/m7shapan/njson v1.0.8 // indirect
	github.com/tidwall/gjson v1.12.1 // indirect
	github.com/tidwall/match v1.1.1 // indirect
	github.com/tidwall/pretty v1.2.0 // indirect
)

// Numen's own code, from this repository.
replace git.sr.ht/~geb/numen => ../../numen

// The browser build of the Vosk binding (see ../vosk-go).
replace github.com/alphacep/vosk-api/go => ../vosk-go
