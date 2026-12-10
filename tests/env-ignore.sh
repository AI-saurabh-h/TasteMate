#!/bin/sh
set -eu

cd "$(git rev-parse --show-toplevel)"

for path in \
  .env .env.local .env.production .env.test.local .env.example.local \
  apps/api/.env apps/api/.env.local services/ai/.env services/ai/.env.test
do
  if ! git check-ignore --quiet --no-index -- "$path"; then
    printf 'Expected Git to ignore %s\n' "$path" >&2
    exit 1
  fi
done

for path in .env.example apps/api/.env.example services/ai/.env.example; do
  if git check-ignore --quiet --no-index -- "$path"; then
    printf 'Expected Git to allow %s\n' "$path" >&2
    exit 1
  fi
done

tracked=$(git ls-files --cached -- ':(glob)**/.env*' ':(exclude,glob)**/.env.example')
if [ -n "$tracked" ]; then
  printf 'Unexpected environment files in Git:\n%s\n' "$tracked" >&2
  exit 1
fi

printf '%s\n' 'Environment file ignore checks passed.'
