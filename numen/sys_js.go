//go:build js

package main

// The web demo builds numen with GOOS=js GOARCH=wasm and runs it in a browser
// (see web/ at the top of this repository). There are no processes or named
// pipes there, so the page provides them as special files in the in-memory
// filesystem that it gives numen.

import (
	"errors"
	"io"
	"os"
	"syscall/js"
)

var terminateSignals = []os.Signal{os.Interrupt}

func mkfifo(path string, mode uint32) error {
	if msg := js.Global().Get("fs").Call("mkfifoSync", path, mode); !msg.IsNull() {
		return errors.New(msg.String())
	}
	return nil
}

// startProgram opens /dev/numen/NAME, which the page reads the actions from.
func startProgram(name string) (io.WriteCloser, func() error) {
	f, err := os.OpenFile("/dev/numen/"+name, os.O_WRONLY, 0)
	if err != nil {
		fatal(err)
	}
	return f, func() error { return nil }
}
