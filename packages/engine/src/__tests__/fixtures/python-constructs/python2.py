# What Python 2 wrote that the grammar still reads: the print and exec statements
import sys

print "to the screen", 42
print >>sys.stderr, "to a file"
exec "x = 1"
exec "y = x" in {"x": 1}
