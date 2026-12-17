#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 4 ]]; then
  printf 'Usage: %s ROOT activate INCOMING TAG or ROOT restore TAG PREVIOUS\n' "$0" >&2
  exit 2
fi

root=$1
operation=$2
if [[ ! $root =~ ^/[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$ || /${root#/}/ == */../* || /${root#/}/ == */./* ]]; then
  printf 'Expected a dedicated absolute deployment root\n' >&2
  exit 2
fi
mkdir -p -- "$root/releases"
exec 9>"$root/.koxora-release.lock"
flock -x 9

valid_tag() {
  [[ $1 =~ ^v(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,4})$ ]]
}

current_target() {
  if [[ -L $root/current ]]; then
    local link
    link=$(readlink "$root/current")
    if [[ $link != releases/* ]] || ! valid_tag "${link#releases/}"; then
      printf 'The current release pointer is outside the release tree\n' >&2
      return 1
    fi
    printf '%s\n' "$link"
  elif [[ -e $root/current ]]; then
    printf 'The current release pointer is not a symlink\n' >&2
    return 1
  else
    printf 'none\n'
  fi
}

switch_to() {
  local target=$1 temporary
  temporary=$(mktemp -d "$root/.activation.XXXXXX")
  ln -s -- "$target" "$temporary/current"
  mv -Tf -- "$temporary/current" "$root/current"
  rmdir -- "$temporary"
}

if [[ $operation == activate ]]; then
  incoming=$3
  tag=$4
  valid_tag "$tag" && [[ $incoming =~ ^candidate-[A-Za-z0-9.-]+$ ]]
  stage="$root/incoming/$incoming"
  target="releases/$tag"
  previous=$(current_target)
  if [[ ! -f $stage/studio/index.html || ! -f $stage/apt/dists/stable/InRelease ||
        ! -f $stage/desktop/latest.json || ! -f $stage/website/release-notes.json ||
        ! -f $stage/.candidate.sha256 ]]; then
    printf 'The incoming snapshot is incomplete\n' >&2
    exit 1
  fi

  if [[ -d $root/$target ]]; then
    cmp --silent "$root/$target/.candidate.sha256" "$stage/.candidate.sha256"
  else
    if [[ $previous != none ]]; then
      # Preserve assets referenced by clients still using the prior signed index or service worker.
      for retained in apt/pool apt/dists/stable/main/binary-amd64/by-hash studio/assets; do
        if [[ -d $root/$previous/$retained ]]; then
          mkdir -p -- "$stage/$retained"
          cp -an -- "$root/$previous/$retained/." "$stage/$retained/"
        fi
      done
    fi
    find "$stage" -type d -exec chmod 0755 {} +
    find "$stage" -type f -exec chmod 0644 {} +
    mv -T -- "$stage" "$root/$target"
  fi
  switch_to "$target"
  printf '%s\n' "$previous"
elif [[ $operation == restore ]]; then
  tag=$3
  previous=$4
  valid_tag "$tag"
  if [[ $(current_target) != "releases/$tag" ]]; then
    printf 'The active release moved after this rollout\n' >&2
    exit 1
  fi
  if [[ $previous == none ]]; then
    rm -- "$root/current"
  else
    [[ $previous == releases/* ]] && valid_tag "${previous#releases/}" && [[ -d $root/$previous ]]
    switch_to "$previous"
  fi
else
  printf 'Unknown deployment operation: %s\n' "$operation" >&2
  exit 2
fi
