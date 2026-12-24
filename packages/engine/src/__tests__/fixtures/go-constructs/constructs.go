// Every construct of Go's grammar that names a field, once at least.
// Read by syntax-tree.test.ts, which compares the reader's tree with the parser's.
package constructs

import (
	"fmt"
	str "strings"
	_ "embed"
	. "math"
)

const (
	First, Second = iota, "two"
	Third float64 = 3.5e2
)

var (
	table   = map[string][]int{"a": {1, 2}, "b": nil}
	grid    [3][4]rune
	implied = [...]string{0: "zero", 2: `raw`}
)

type Celsius = float64

type Number interface {
	~int | ~float64
	String() string
}

type Pair[K comparable, V any] struct {
	Key   K `json:"key" env:"KEY"`
	Value V
	*Node
	fmt.Stringer
}

type Node struct {
	next     *Node
	incoming <-chan (int)
	apply    func(a, b int, rest ...string) (n int, err error)
}

func Map[T, U any](items []T, each func(T) U) []U {
	out := make([]U, 0, len(items))
	for _, item := range items {
		out = append(out, each(item))
	}
	return out
}

func (n *Node) Walk(visit func(*Node) bool, depth ...int) (count int, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("walk: %v", r)
		}
	}()
	go fmt.Println(str.Repeat("-", 3), Pi)
outer:
	for i := 0; i < 10; i++ {
		switch at := n.next; {
		case at == nil:
			break outer
		case visit(at), i > 5:
			count += 1
			fallthrough
		default:
			continue outer
		}
	}
	switch x := any(n).(type) {
	case nil, *Node:
		_ = x
	case error:
		goto done
	}
	select {
	case v, ok := <-n.incoming:
		_, _ = v, ok
	case out := <-make(chan int):
		out--
	default:
	}
done:
	if part := table["a"][0:1:2]; len(part) > 0 && !(count != 0) {
		return Map[int, string](part, nil)[0:][0][1:2:3] == "", nil
	} else if count &^= 1; count > 0 {
		return ^count, nil
	} else {
		ch := make(chan<- int, 1)
		ch <- -count
	}
	pair := Pair[string, int]{Key: "k", Value: int(2.0)}
	_ = []interface{}{pair.Key, 'r', 1i, true, struct{ X int }{X: 1}, (*Node)(nil), []byte("x")}
	for range table {
	}
	return
}
