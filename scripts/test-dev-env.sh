#!/usr/bin/env bash
# Tests scripts/load-env.sh (the .env loader used by dev.sh). Run: bash scripts/test-dev-env.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

WARNINGS=0
warn() { WARNINGS=$((WARNINGS + 1)); echo "warn: $*"; }
# shellcheck disable=SC1091
. "$ROOT/scripts/load-env.sh"

FAILED=0
assert_eq() { # name expected actual
  if [[ "$2" == "$3" ]]; then
    echo "ok   $1"
  else
    echo "FAIL $1: expected [$2] got [$3]"
    FAILED=1
  fi
}

ENV_FILE="$TMP/.env"
# CRLF line endings throughout, like a file saved by a Windows editor
{
  printf '\xEF\xBB\xBF# a comment line\r\n'
  printf '\r\n'
  printf 'PLAIN=hello\r\n'
  printf 'SEED_USERS=Aaaa, Bbbb, Cccc\r\n'
  printf 'DQ="Family Goals <noreply@example.com>"\r\n'
  printf "SQ='single quoted # not a comment'\\r\\n"
  printf 'INJECT=$(touch %s/pwned) `touch %s/pwned2` $HOME\r\n' "$TMP" "$TMP"
  printf 'INLINE=value here # trailing comment\r\n'
  printf 'HASHY=abc#def\r\n'
  printf 'QUOTED_COMMENT="kept" # comment\r\n'
  printf 'EMPTY=\r\n'
  printf 'EMPTY_COMMENT= # only a comment\r\n'
  printf 'export EXPORTED=yes\r\n'
  printf '   INDENTED = spaced out  \r\n'
  printf 'not a valid line\r\n'
  printf '1BAD=nope\r\n'
  printf 'LAST=no trailing newline'
} > "$ENV_FILE"

export PLAIN=overridden-by-env-file
load_env_file "$ENV_FILE"

assert_eq "plain value (overrides the shell)" "hello" "$PLAIN"
assert_eq "unquoted value with spaces and commas" "Aaaa, Bbbb, Cccc" "$SEED_USERS"
assert_eq "double-quoted value" "Family Goals <noreply@example.com>" "$DQ"
assert_eq "single-quoted value keeps #" "single quoted # not a comment" "$SQ"
assert_eq "command substitution stays literal" \
  "\$(touch $TMP/pwned) \`touch $TMP/pwned2\` \$HOME" "$INJECT"
assert_eq "command substitution did not run" "no" \
  "$([[ -e "$TMP/pwned" || -e "$TMP/pwned2" ]] && echo yes || echo no)"
assert_eq "inline comment stripped" "value here" "$INLINE"
assert_eq "# inside a word is kept" "abc#def" "$HASHY"
assert_eq "comment after a quoted value" "kept" "$QUOTED_COMMENT"
assert_eq "empty value" "" "${EMPTY-unset}"
assert_eq "empty value with comment" "" "${EMPTY_COMMENT-unset}"
assert_eq "export prefix" "yes" "$EXPORTED"
assert_eq "indented key, spaces around =" "spaced out" "$INDENTED"
assert_eq "last line without newline" "no trailing newline" "$LAST"
assert_eq "invalid lines skipped with a warning each" "2" "$WARNINGS"
assert_eq "values are exported to child processes" "Aaaa, Bbbb, Cccc" \
  "$(bash -c 'printf %s "$SEED_USERS"')"

assert_eq "missing file is a no-op" "0" "$(load_env_file "$TMP/nope"; echo $?)"

if [[ $FAILED -ne 0 ]]; then
  echo "dev env loader tests FAILED"
  exit 1
fi
echo "dev env loader tests passed"
