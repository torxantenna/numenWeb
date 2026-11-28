//go:build !js

package main

import (
	"io"
	"os"
	"os/exec"
	"syscall"
)

// The few things numen does differently when built for the web demo; see
// sys_js.go.

var terminateSignals = []os.Signal{os.Interrupt, syscall.SIGHUP, syscall.SIGINT, syscall.SIGTERM}

func mkfifo(path string, mode uint32) error {
	return syscall.Mkfifo(path, mode)
}

// startProgram starts a program that reads actions on its standard input, like
// dotool, and returns its standard input and a function that waits for it.
func startProgram(name string) (io.WriteCloser, func() error) {
	cmd := exec.Command(name)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		fatal(err)
	}
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		fatal(err)
	}
	return stdin, cmd.Wait
}
