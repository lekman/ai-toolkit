# The machines to reconnect, from `hc machine ls --json`.
# Prints {login: [names], all: [{name, state, target}]}.
# A machine shows needs_login when its SSH login failed, for example while the
# SSH agent had no keys. connecting, connected and unreachable need nothing
# from the restore: Herdr retries those by itself.
{
  login: [(.machines // [])[] | select(.state == "needs_login") | .name],
  all: [(.machines // [])[] | {name, state, target}]
}
