package opt

import (
	"errors"
	"strings"
)

type setter interface {
	Set(string) error
}

type funcSetter func(string) error

func (f funcSetter) Set(s string) error {
	return f(s)
}

type boolFuncSetter func(bool) error

func (f boolFuncSetter) Set(s string) error {
	for _, v := range []string{"1", "t", "true", "y", "yes", "on"} {
		if strings.EqualFold(s, v) {
			_ = f(true)
			return nil
		}
	}
	for _, v := range []string{"0", "f", "false", "n", "no", "off"} {
		if strings.EqualFold(s, v) {
			_ = f(false)
			return nil
		}
	}
	return errors.New("invalid boolean value: " + s)
}

type flagFuncSetter func() error

func (f flagFuncSetter) Set(s string) error {
	bf := func(b bool) error {
		if !b {
			return nil
		}
		return f()
	}
	return boolFuncSetter(bf).Set(s)
}

type option struct {
	Name   string
	Setter setter
}

type OptSet struct {
	opts      []*option
	args      []string // parsed positional arguments
	leftovers []string // remaining arguments after error
}

func NewOptSet() *OptSet              { return &OptSet{} }
func (o *OptSet) Args() []string      { return o.args }
func (o *OptSet) Leftovers() []string { return o.leftovers }

func (o *OptSet) getShort(name string) *option {
	if len([]rune(name)) != 1 {
		return nil
	}
	for _, opt := range o.opts {
		if opt.Name == string(name) {
			return opt
		}
	}
	return nil
}

func (o *OptSet) getLong(name string) (*option, bool) {
	var prefixed *option
	for _, opt := range o.opts {
		if len([]rune(opt.Name)) < 2 {
			continue
		}
		if opt.Name == name {
			return opt, true
		}
		if strings.HasPrefix(opt.Name, name) {
			if prefixed != nil {
				return prefixed, false
			}
			prefixed = opt
		}
	}
	return prefixed, true
}

func (o *OptSet) add(name string, s setter) {
	if o.getShort(name) != nil {
		panic("option already defined: " + name)
	}
	if opt, _ := o.getLong(name); opt != nil {
		panic("option already defined: " + name)
	}
	o.opts = append(o.opts, &option{name, s})
}

func (o *OptSet) Func(name string, f func(string) error) {
	o.add(name, funcSetter(f))
}

func (o *OptSet) BoolFunc(name string, f func(bool) error) {
	o.add(name, boolFuncSetter(f))
}

func (o *OptSet) FlagFunc(name string, f func() error) {
	o.add(name, flagFuncSetter(f))
}

func (o *OptSet) Alias(name string, aliases ...string) {
	opt := o.getShort(name)
	if opt == nil {
		opt, _ = o.getLong(name)
		if opt == nil {
			panic("option not defined: " + name)
		}
	}
	for _, a := range aliases {
		o.opts = append(o.opts, &option{a, opt.Setter})
	}
}

func (o *OptSet) Parse(interspersed bool, arguments []string) error {
	for len(arguments) > 0 {
		a := arguments[0]

		switch {
		// Positional argument
		case a == "" || a == "-" || a[0] != '-':
			if interspersed {
				o.args = append(o.args, a)
				arguments = arguments[1:]
			} else {
				o.args = append(o.args, arguments...)
				arguments = nil
			}

		case a == "--":
			o.args = append(o.args, arguments[1:]...)
			arguments = nil

		// Long option
		case a[1] == '-':
			a = a[2:]
			var err error
			opt, ok := o.getLong(a)
			if opt == nil {
				name, value, found := strings.Cut(a, "=")
				if found {
					opt, ok = o.getLong(name)
					if opt == nil {
						err = errors.New("unknown option: --" + name)
					} else if !ok {
						err = errors.New("ambiguous option abbreviation: --" + name)
					} else {
						err = opt.Setter.Set(value)
						arguments = arguments[1:]
					}
				} else {
					err = errors.New("unknown option: --" + a)
				}
			} else if !ok {
				err = errors.New("ambiguous option abbreviation: --" + a)
			} else if f, ok := opt.Setter.(boolFuncSetter); ok {
				err = f(true)
				arguments = arguments[1:]
			} else if f, ok := opt.Setter.(flagFuncSetter); ok {
				err = f()
				arguments = arguments[1:]
			} else {
				f := opt.Setter.(funcSetter)
				if len(arguments) >= 2 {
					err = f(arguments[1])
					arguments = arguments[2:]
				} else {
					err = errors.New("option requires argument: --" + opt.Name)
				}
			}
			if err != nil {
				o.leftovers = arguments
				return err
			}

		// Short option
		default:
			a = a[1:]
			var err error
			for i, r := range a {
				opt := o.getShort(string(r))
				if opt == nil {
					o.leftovers = arguments
					return errors.New("unknown option: -" + string(r))
				}
				if f, ok := opt.Setter.(boolFuncSetter); ok {
					err = f(true)
					if err != nil {
						break
					}
				} else if f, ok := opt.Setter.(flagFuncSetter); ok {
					err = f()
					if err != nil {
						break
					}
				} else {
					f := opt.Setter.(funcSetter)
					if i+1 < len([]rune(a)) {
						err = f(string([]rune(a)[i+1:]))
						break
					} else {
						if len(arguments) < 2 {
							return errors.New("option requires argument: -" + string(r))
						}
						err = f(arguments[1])
						arguments = arguments[1:]
						break
					}
				}
			}
			arguments = arguments[1:]
			if err != nil {
				o.leftovers = arguments
				return err
			}
		}
	}

	return nil
}
