# Prints a shell command as the stack guard reads it: heredoc bodies left
# out, quote characters removed, and inside quotes every blank and shell
# operator (; & | < > ( )) turned into the unit separator \037.
#
# So a quoted string can no longer look like a command (`gh pr create` in a
# commit message becomes gh\037pr\037create), but a quoted folder after `cd`
# keeps its name, and the guard turns \037 back into a space to use it.
#
# One pass, character by character, so single quotes inside double quotes
# (and the other way round) keep their meaning. A heredoc that starts with
# <<- ends at its word after leading tabs, as in bash.

function mask(ch) {
  return (ch ~ /[ \t;&|<>()]/) ? "\037" : ch
}

{
  line = $0
  if (ending != "") {
    word = line
    if (tabs) sub(/^\t+/, "", word)
    if (word == ending) ending = ""
    next
  }
  if (!continued) {
    out = ""
    pending = ""
  }
  continued = 0
  comment = 0
  n = length(line)
  i = 1
  while (i <= n) {
    c = substr(line, i, 1)
    if (state == "single") {
      if (c == "'") state = ""
      else out = out mask(c)
      i++
      continue
    }
    # Remove an unescaped backslash-newline before splitting words.
    if (!comment && c == "\\" && i == n) {
      continued = 1
      break
    }
    if (state == "double") {
      if (c == "\\" && i < n) {
        out = out mask(substr(line, i + 1, 1))
        i += 2
        continue
      }
      if (c == "\"") state = ""
      else out = out mask(c)
      i++
      continue
    }
    if (c == "\\" && i < n) {
      out = out substr(line, i, 2)
      i += 2
      continue
    }
    # A trailing backslash in a shell comment cannot join the next command.
    if (c == "#" && (out == "" || out ~ /[ \t;&|()<>]$/)) comment = 1
    if (c == "'") { state = "single"; i++; continue }
    if (c == "\"") { state = "double"; i++; continue }
    if (substr(line, i, 2) == "<<" && substr(line, i + 2, 1) != "<") {
      rest = substr(line, i + 2)
      if (match(rest, /^-?[ \t]*["']?[A-Za-z_][A-Za-z0-9_]*["']?/)) {
        operator = substr(rest, 1, RLENGTH)
        pending_tabs = (substr(operator, 1, 1) == "-")
        pending = operator
        sub(/^-?[ \t]*["']?/, "", pending)
        sub(/["']$/, "", pending)
        out = out "<<"
        i += 2 + RLENGTH
        continue
      }
    }
    out = out c
    i++
  }
  if (continued) next
  print out
  if (pending != "" && state == "") {
    ending = pending
    tabs = pending_tabs
  }
}

END {
  if (continued) print out
}
