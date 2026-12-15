# resume: get back to a Claude Code session that ran in this folder.
#
#   resume          choose from the sessions recorded for this folder
#   resume xo       only sessions whose name contains "xo"
#   resume -a       also list sessions that were never named
#   resume -n       print the command and do not run it
#
# A session that has ended starts again with its --name and --remote-control,
# which come from its transcript (--name or /rename). A session that is still
# running in a Herdr terminal is not started twice: resume attaches to that
# terminal instead (ctrl+\ detaches). One running outside Herdr is named in a
# note and left alone. One match goes straight ahead; several open a list.
# Sessions older than 30 days are left out, and one older than a day is
# marked, because resuming an old transcript rolls it back.

resume() {
  emulate -L zsh
  zmodload -F zsh/stat b:zstat
  zmodload zsh/datetime

  local dry=0 all=0
  while [[ $1 == -[an] ]]; do
    [[ $1 == -n ]] && dry=1
    [[ $1 == -a ]] && all=1
    shift
  done
  local filter=${(L)1}

  local proj=~/.claude/projects/${PWD//[^A-Za-z0-9]/-}
  local -a files=($proj/*.jsonl(N.om^mh+720))
  if (( ! $#files )); then
    print -u2 "No session found under ${PWD/#$HOME/~}"
    return 1
  fi

  # Sessions running now, by session id.
  local -A live
  local f pid sid t
  for f in ~/.claude/sessions/*.json(N); do
    pid=${f:t:r}
    kill -0 $pid 2>/dev/null || continue
    sid=$(jq -r '.sessionId // empty' $f 2>/dev/null)
    [[ -n $sid ]] && live[$sid]=$pid
  done

  # Herdr terminals on this machine that run Claude Code in this folder,
  # by the pid of the program in front.
  local -A term_of
  if (( $#live )) && (( $+commands[hc] )); then
    for t in ${(f)"$(hc ls 2>/dev/null | jq -r --arg cwd $PWD \
      '.terminals[]? | select(.agent == "claude-code" and .cwd == $cwd
        and (.address | contains("/") | not)) | .address' 2>/dev/null)"}; do
      pid=$(hc get $t 2>/dev/null | jq -r '.foreground.pid // empty' 2>/dev/null)
      [[ -n $pid ]] && term_of[$pid]=$t
    done
  fi

  local -A seen
  local -a ids names terms labels elsewhere
  local unnamed=0
  local id name key age mins
  for f in $files; do
    id=${f:t:r}
    name=$(LC_ALL=C grep -a -o '"type":"custom-title","customTitle":"[^"]*"' $f \
      | tail -1 | sed 's/.*"customTitle":"//; s/"$//')
    key=${name:-$id}
    # Newest transcript first, so an older copy of a name is never offered.
    [[ -n ${seen[$key]} ]] && continue
    seen[$key]=1
    [[ -n $filter && ${(L)name} != *$filter* ]] && continue
    if [[ -z $name ]] && (( ! all )); then (( unnamed++ )); continue; fi
    if [[ -n ${live[$id]} ]]; then
      t=${term_of[${live[$id]}]}
      if [[ -z $t ]]; then
        elsewhere+=("${name:-${id[1,8]}} (pid ${live[$id]})")
        continue
      fi
      ids+=$id; names+=("$name"); terms+=$t
      labels+=("${name:-(unnamed ${id[1,8]})}  ·  running in Herdr terminal $t: attach")
      continue
    fi
    mins=$(( (EPOCHSECONDS - $(zstat +mtime $f)) / 60 ))
    if (( mins < 60 )); then age="${mins} min ago"
    elif (( mins < 2880 )); then age="$(( mins / 60 )) h ago"
    else age="$(( mins / 1440 )) days ago"; fi
    (( mins >= 1440 )) && age+="  (over a day old: consider a fresh start)"
    ids+=$id; names+=("$name"); terms+=("")
    labels+=("${name:-(unnamed ${id[1,8]})}  ·  last used $age")
  done

  (( $#elsewhere )) && print -u2 "resume: running outside Herdr, left out: ${(j:, :)elsewhere}"
  if (( ! $#ids )); then
    print -u2 "No session found under ${PWD/#$HOME/~}${filter:+ matching \"$1\"}"
    (( unnamed )) && print -u2 "($unnamed unnamed sessions hidden; resume -a lists them)"
    return 1
  fi

  local i=1
  if (( $#ids > 1 )); then
    _resume_pick "Which session in ${PWD/#$HOME/~}?" $labels || return 1
    i=$REPLY
  fi

  local -a cmd
  if [[ -n ${terms[$i]} ]]; then
    cmd=(hc attach ${terms[$i]})
    print -ru2 -- "resume: ${names[$i]:-${ids[$i][1,8]}} is running in ${terms[$i]}, attaching (ctrl+\\ detaches)"
  else
    cmd=(claude)
    [[ -n ${names[$i]} ]] && cmd+=(--name "${names[$i]}" --remote-control "${names[$i]}")
    cmd+=(--resume ${ids[$i]})
    print -u2 "resume: ${(q-)cmd}"
  fi
  (( dry )) && return 0
  $cmd
}

# _resume_pick <header> <item>...: up/down (or k/j) to move, Enter to choose,
# q or Esc to cancel. Sets REPLY to the chosen index, 1-based.
_resume_pick() {
  emulate -L zsh
  local header=$1; shift
  local -a items=("$@")
  local n=$#items sel=1 key k2 k3 j
  {
    print -n '\e[?25l' >/dev/tty
    while true; do
      print -r -- "$header  (↑/↓, Enter, q)" >/dev/tty
      for (( j = 1; j <= n; j++ )); do
        if (( j == sel )); then print -r -- $'\e[7m'"> ${items[j]}"$'\e[0m' >/dev/tty
        else print -r -- "  ${items[j]}" >/dev/tty; fi
      done
      read -rsk1 key </dev/tty || return 1
      case $key in
        $'\e')
          # An arrow key is Esc [ A or Esc [ B; a lone Esc cancels.
          if read -rsk1 -t 0.05 k2 </dev/tty && read -rsk1 -t 0.05 k3 </dev/tty; then
            [[ $k3 == A ]] && (( sel = sel > 1 ? sel - 1 : n ))
            [[ $k3 == B ]] && (( sel = sel < n ? sel + 1 : 1 ))
          else
            return 1
          fi ;;
        k) (( sel = sel > 1 ? sel - 1 : n )) ;;
        j) (( sel = sel < n ? sel + 1 : 1 )) ;;
        $'\n'|$'\r') REPLY=$sel; return 0 ;;
        q) return 1 ;;
      esac
      print -n "\e[$(( n + 1 ))A\e[J" >/dev/tty
    done
  } always {
    print -n '\e[?25h' >/dev/tty
  }
}
