#!/usr/bin/env bash
# load-env.sh — load a Docker Compose style .env file into the environment of the calling shell.
# Sourced by dev.sh; tested by scripts/test-dev-env.sh.
#
# Why not `. .env`? Compose's env-file syntax is not shell syntax: `SEED_USERS=Ann, Bob` is valid for
# Compose but bash would try to run `Bob` as a command. This parser never evaluates anything:
#   - blank lines and lines starting with # are skipped; a leading `export ` is allowed
#   - KEY must match [A-Za-z_][A-Za-z0-9_]*; other lines are skipped with a warning that names the
#     line number only (never the value, which may be a secret)
#   - a value wrapped in matching "double" or 'single' quotes has them stripped
#   - otherwise the value is kept literally (spaces, commas, $ and all: no expansion, no commands),
#     minus a trailing " # comment" (a # only counts as a comment after whitespace) and trailing
#     whitespace
#   - CRLF line endings and a leading UTF-8 BOM are tolerated
# Variables are exported, overriding whatever the shell already had.

load_env_file() {
  local file="$1" line key value lineno=0 bom=$'\xEF\xBB\xBF'
  [[ -f "$file" ]] || return 0

  while IFS= read -r line || [[ -n "$line" ]]; do
    lineno=$((lineno + 1))
    [[ $lineno -eq 1 ]] && line="${line#"$bom"}"
    line="${line%$'\r'}"
    line="${line#"${line%%[![:space:]]*}"}" # trim leading whitespace
    [[ -z "$line" || "$line" == \#* ]] && continue

    if [[ "$line" == export[[:space:]]* ]]; then
      line="${line#export}"
      line="${line#"${line%%[![:space:]]*}"}"
    fi

    if [[ ! "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]]; then
      warn "Ignoring line $lineno of ${file##*/}: not in KEY=VALUE form"
      continue
    fi
    key="${BASH_REMATCH[1]}"
    value="${BASH_REMATCH[2]}"

    if [[ "$value" =~ ^[[:space:]]+# ]]; then
      value="" # `KEY= # comment`
    else
      value="${value#"${value%%[![:space:]]*}"}" # trim leading whitespace
      if [[ "$value" =~ ^\"([^\"]*)\"[[:space:]]*(#.*)?$ ]]; then
        value="${BASH_REMATCH[1]}"
      elif [[ "$value" =~ ^\'([^\']*)\'[[:space:]]*(#.*)?$ ]]; then
        value="${BASH_REMATCH[1]}"
      else
        value="${value%%[[:space:]]#*}"            # drop an inline " # comment"
        value="${value%"${value##*[![:space:]]}"}" # trim trailing whitespace
      fi
    fi

    export "$key=$value"
  done < "$file"
}
