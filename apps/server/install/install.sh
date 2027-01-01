#!/bin/sh
# Installs @command@, the command line of @name@, for you alone: nothing here asks for sudo.
#
#   curl -fsSL @address@/install.sh | sh                    install it, or bring it up to date
#   curl -fsSL @address@/install.sh | sh -s -- --remove     take it away again
#
# What it writes:
#   ~/.local/share/@command@    the program with everything it needs: nothing is built, and no package is fetched
#   ~/.local/bin/@command@      what you type
#   one line in your shell's startup file, only when ~/.local/bin is not on your PATH
#
# It runs on the Node.js you have (@needs@ or later). Where there is none, it fetches one for itself from nodejs.org,
# checks it against the sums published there, and keeps it in the first folder above.
set -eu

command='@command@'
address='@address@'
archive='@archive@'
sha256='@sha256@'
release='@release@'
needs='@needs@'
program='@bin@'
node_release='@node@'

home="${XDG_DATA_HOME:-$HOME/.local/share}/$command"
bin="${XDG_BIN_HOME:-$HOME/.local/bin}"
mark="# put here by the installer of $command"

say() { printf '%s\n' "$*"; }
stop() { printf '%s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

fetch() { # an address, and the file to write it to; a minute of silence is an answer too
  if has curl; then curl -fsSL --retry 2 --connect-timeout 30 --speed-limit 1 --speed-time 60 -o "$2" "$1" || stop "Could not fetch $1"
  elif has wget; then wget -q -T 60 -O "$2" "$1" || stop "Could not fetch $1"
  else stop "This needs curl or wget."; fi
}

sum_of() {
  if has sha256sum; then sha256sum "$1"
  elif has shasum; then shasum -a 256 "$1"
  elif has openssl; then openssl dgst -sha256 -r "$1"
  else stop "This needs sha256sum, shasum or openssl, to check what it fetched."; fi | cut -d ' ' -f 1
}

machine() {
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) stop "On Windows, in PowerShell:  irm $address/install.ps1 | iex" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) cpu=x64 ;;
    arm64 | aarch64) cpu=arm64 ;;
    *) stop "There is no build of $command for $(uname -m)." ;;
  esac
  # A terminal that runs as Intel on an Apple silicon Mac says x86_64
  if [ "$os" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then cpu=arm64; fi
}

# The file node itself is, when it is recent enough: a version manager's stand-in answers by the folder it is called from.
node_here() {
  has node || return 1
  node -e 'const at = (v) => v.split(".").reduce((n, x) => n * 1000 + Number(x), 0);
    if (at(process.versions.node) < at(process.argv[1])) process.exit(1);
    console.log(process.execPath)' "$needs" 2>/dev/null </dev/null
}

node_of_its_own() {
  node="$home/node/$node_release/bin/node"
  if [ -x "$node" ]; then return; fi
  if [ "$os" = linux ] && ls /lib/ld-musl-* >/dev/null 2>&1; then
    stop "This needs Node.js $needs or later, and nodejs.org has none for this system. On Alpine:  apk add nodejs"
  fi
  name="node-v$node_release-$os-$cpu"
  from="${NODEJS_ORG_MIRROR:-https://nodejs.org/dist}/v$node_release"
  say "Node.js $needs or later is not here: fetching $node_release from ${from%%/v*}, for $command alone."
  fetch "$from/$name.tar.gz" "$work/node.tar.gz"
  fetch "$from/SHASUMS256.txt" "$work/sums"
  sum="$(grep "  $name.tar.gz\$" "$work/sums" | cut -d ' ' -f 1)"
  if [ -z "$sum" ] || [ "$(sum_of "$work/node.tar.gz")" != "$sum" ]; then stop "What came from $from is not what its sums say. Nothing was installed."; fi
  tar -xzf "$work/node.tar.gz" -C "$work" "$name/bin/node" "$name/LICENSE"
  rm -rf "$home/node"
  mkdir -p "$home/node/$node_release"
  mv "$work/$name/bin" "$work/$name/LICENSE" "$home/node/$node_release/"
}

startup_file() {
  case "${SHELL:-}" in
    */zsh) say "${ZDOTDIR:-$HOME}/.zshrc" ;;
    */fish) say "${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish" ;;
    */bash) if [ "$(uname -s)" = Darwin ]; then say "$HOME/.bash_profile"; else say "$HOME/.bashrc"; fi ;;
    *) say "$HOME/.profile" ;;
  esac
}

is_ours() { [ -f "$1" ] && grep -qF "$mark" "$1"; }

put_on_path() {
  case ":$PATH:" in *":$bin:"*) return ;; esac
  # A job of a pipeline has no next terminal: GitHub's is told for its next steps, another's is told where it is
  if [ -n "${GITHUB_PATH:-}" ]; then say "$bin" >> "$GITHUB_PATH"; return; fi
  if [ -n "${CI:-}" ]; then say "It is at $bin/$command"; return; fi
  file="$(startup_file)"
  case "$file" in
    *.fish) line="fish_add_path \"$bin\" $mark" ;;
    *) line="export PATH=\"$bin:\$PATH\" $mark" ;;
  esac
  if ! is_ours "$file"; then
    mkdir -p "$(dirname "$file")"
    printf '\n%s\n' "$line" >> "$file"
    say "$bin is on your PATH from your next terminal on ($file)."
  fi
  say "In this one, first:  export PATH=\"$bin:\$PATH\""
}

remove() {
  if [ -e "$bin/$command" ] && is_ours "$bin/$command"; then rm -f "$bin/$command"; fi
  rm -rf "$home"
  file="$(startup_file)"
  if is_ours "$file"; then
    kept="$(grep -vF "$mark" "$file" || true)"
    # One that held nothing else was made for the line
    if [ -n "$kept" ] || [ -L "$file" ]; then printf '%s\n' "$kept" > "$file"; else rm -f "$file"; fi
  fi
  say "$command is removed. What it kept of your projects is yours: @folder@ in each of them, and in $HOME."
}

install() {
  machine
  if [ -e "$bin/$command" ] && ! is_ours "$bin/$command"; then
    stop "There is another $command at $bin/$command, which this did not put there. Move it, then run this again."
  fi
  mkdir -p "$home/versions" "$bin"
  work="$(mktemp -d "$home/work.XXXXXX")"
  trap 'rm -rf "$work"' EXIT
  trap 'exit 130' INT TERM

  node="$(node_here)" || node_of_its_own

  this="$home/versions/${archive%.tgz}"
  if [ ! -d "$this" ]; then
    fetch "$address/install/$archive" "$work/$archive"
    if [ "$(sum_of "$work/$archive")" != "$sha256" ]; then stop "What came from $address is not what it says it gives. Nothing was installed: try again."; fi
    mkdir "$work/new"
    tar -xzf "$work/$archive" -C "$work/new"
    # What a computer may be too old for is loaded once, before anything is put in place of what works
    "$node" "$work/new/check.cjs" </dev/null || stop "$command does not run on this computer, so nothing was changed."
    mv "$work/new" "$this"
  fi

  cat > "$work/$command" <<LAUNCHER
#!/bin/sh
$mark, from $address
node='$node'
if [ ! -x "\$node" ]; then
  node="\$(command -v node)" || { echo "The Node.js $command was installed with is gone. Install it again:  curl -fsSL $address/install.sh | sh" >&2; exit 127; }
fi
exec "\$node" '$this/$program' "\$@"
LAUNCHER
  chmod 755 "$work/$command"
  mv -f "$work/$command" "$bin/$command"
  # The version before this one may still be running somewhere: it goes with the next
  for old in "$home"/versions/*; do
    if [ "$old" != "$this" ] && [ -n "$(find "$old" -maxdepth 0 -mtime +0)" ]; then rm -rf "$old"; fi
  done

  say "$command $release is installed."
  put_on_path
  found="$(command -v "$command" || true)"
  if [ -n "$found" ] && [ "$found" != "$bin/$command" ]; then say "Note: $found comes before it on your PATH."; fi
  say ""
  say "Next, in a repository of yours:  $command open"
  say "Or without a browser:            $command analyze"
}

# Nothing runs before the whole of it has arrived
case "${1:-}" in
  --remove) remove ;;
  '') install ;;
  *) stop "It takes --remove, or nothing." ;;
esac
