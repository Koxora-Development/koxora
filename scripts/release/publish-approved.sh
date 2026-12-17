#!/usr/bin/env bash
set -euo pipefail
umask 077

[[ ${GITHUB_REF:-} == refs/heads/main && ${GITHUB_EVENT_NAME:-} == workflow_dispatch && ${KOXORA_PUBLISH_ENABLED:-} == yes ]]
[[ ${CANDIDATE_ID:-} =~ ^[1-9][0-9]*$ && ${APPROVED_SHA256:-} =~ ^[a-f0-9]{64}$ &&
   ${CANDIDATE_TAG:-} =~ ^candidate-[0-9]+\.[0-9]+\.[0-9]+-[0-9]+-[0-9]+$ ]]
: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}" "${KOXORA_PROD_HOST:?}" "${KOXORA_PROD_ROOT:?}"
: "${KOXORA_PROD_SSH_KEY:?}" "${KOXORA_PROD_KNOWN_HOSTS:?}" "${KOXORA_UPDATE_URL:?}"
: "${KOXORA_APT_INDEX_URL:?}" "${KOXORA_STUDIO_URL:?}" "${KOXORA_RELEASE_NOTES_URL:?}"
[[ $GITHUB_REPOSITORY =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ &&
   $KOXORA_PROD_HOST =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*$ &&
   $KOXORA_PROD_ROOT =~ ^/[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$ &&
   /${KOXORA_PROD_ROOT#/}/ != */../* && /${KOXORA_PROD_ROOT#/}/ != */./* ]]
for url in "$KOXORA_UPDATE_URL" "$KOXORA_APT_INDEX_URL" "$KOXORA_STUDIO_URL" "$KOXORA_RELEASE_NOTES_URL"; do
  [[ $url == https://* ]]
done

tool_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d "${RUNNER_TEMP:-/tmp}/koxora-production.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/assets" "$work/stage/desktop" "$work/stage/apt" "$work/stage/studio" "$work/stage/website"

gh api "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" > "$work/release.json"
tag=$(jq -er .tag_name "$work/release.json")
draft=$(jq -er '.draft | tostring' "$work/release.json")
[[ $tag == "$CANDIDATE_TAG" || $draft == false ]]
gh release download --repo "$GITHUB_REPOSITORY" "$tag" --dir "$work/assets" --pattern '*'
node "$tool_dir/verify-candidate.mjs" verify "$work/assets" "$APPROVED_SHA256" "$CANDIDATE_TAG" "$CANDIDATE_ID" > "$work/approved.json"
version=$(jq -er .version "$work/approved.json")
release_tag=$(jq -er .releaseTag "$work/approved.json")
source_commit=$(jq -er .sourceCommit "$work/approved.json")
profile=$(jq -er '.profile // "full"' "$work/approved.json")
[[ $(jq -er .target_commitish "$work/release.json") == "$source_commit" ]]
git merge-base --is-ancestor "$source_commit" "$GITHUB_SHA"
if git show-ref --verify --quiet "refs/tags/$release_tag"; then
  [[ $(git rev-parse "refs/tags/$release_tag^{commit}") == "$source_commit" ]]
fi
if [[ $draft == false ]]; then
  [[ $tag == "$release_tag" ]]
fi

if gh api "repos/$GITHUB_REPOSITORY/releases/latest" > "$work/latest.json" 2> "$work/latest-error"; then
  if [[ $(jq -er .id "$work/latest.json") != "$CANDIDATE_ID" ]]; then
    latest=$(jq -er .tag_name "$work/latest.json")
    [[ $latest =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
    [[ $release_tag != "$latest" && $(printf '%s\n' "$latest" "$release_tag" | sort -V | tail -n 1) == "$release_tag" ]]
    if [[ $profile == linux ]] &&
      ! jq -e '.assets | type == "array" and length > 0 and
        all(.[]; (.name | type == "string") and (.name | test("\\.(exe|msi|dmg)$"; "i") | not))' \
        "$work/latest.json" >/dev/null; then
      echo 'The previous release must have a valid Linux-only asset list before publishing another Linux-only release.' >&2
      exit 1
    fi
  fi
elif ! grep -Fq 'HTTP 404' "$work/latest-error"; then
  cat "$work/latest-error" >&2
  exit 1
fi

printf '%s\n' "$KOXORA_PROD_SSH_KEY" > "$work/deploy-key"
printf '%s\n' "$KOXORA_PROD_KNOWN_HOSTS" > "$work/known-hosts"
ssh_target=(ssh -i "$work/deploy-key" -o "UserKnownHostsFile=$work/known-hosts"
  -o StrictHostKeyChecking=yes -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=10 "$KOXORA_PROD_HOST")
"${ssh_target[@]}" "test -d $KOXORA_PROD_ROOT && test -w $KOXORA_PROD_ROOT"

cp -- "$work/assets/latest.json" "$work/stage/desktop/latest.json"
tar -xzf "$work/assets/apt-repository.tar.gz" -C "$work/stage/apt" --no-same-owner --no-same-permissions
tar -xzf "$work/assets/studio-web.tar.gz" -C "$work/stage/studio" --no-same-owner --no-same-permissions
test -f "$work/stage/apt/dists/stable/InRelease"
test -f "$work/stage/studio/index.html"
debs=("$work/assets"/*.deb)
cmp --silent "${debs[0]}" "$work/stage/apt/pool/main/k/koxora/koxora_${version}_amd64.deb"
archive_keyring="$work/stage/apt/koxora-archive-keyring.gpg"
mkdir -m 700 "$work/gpg"
gpgv --keyring "$archive_keyring" "$work/stage/apt/dists/stable/InRelease"
# Read the primary fingerprint from the same verified public keyring clients receive.
apt_fingerprint=$(gpg --no-options --homedir "$work/gpg" --batch --with-colons --show-keys "$archive_keyring" |
  awk -F: '$1 == "pub" { count++; primary = 1 }
           $1 == "fpr" && primary { fingerprint = $10; primary = 0 }
           END { if (count != 1 || fingerprint == "") exit 1; print fingerprint }')
apt_base_url="${KOXORA_APT_INDEX_URL%dists/stable/InRelease}"
write_download_catalog() {
  node "$tool_dir/verify-candidate.mjs" catalog "$work/assets/release-notes.md" "$version" \
    "$1" "$GITHUB_REPOSITORY" "$2" "$work/approved.json" "$KOXORA_APT_INDEX_URL" "$apt_fingerprint"
}
write_download_catalog "$(jq -er .created_at "$work/release.json")" "$work/validated-catalog.json"
printf '%s\n' "$APPROVED_SHA256" > "$work/stage/.candidate.sha256"

verify_hosted_assets() {
  jq -e \
    --arg digest "$APPROVED_SHA256" --argjson manifest_size "$(wc -c < "$work/assets/candidate.json")" \
    --slurpfile approved "$work/approved.json" '
    (([.assets[] | {name, size, sha256: (.digest | sub("^sha256:"; ""))}] | sort_by(.name)) ==
      ($approved[0].assets + [{name: "candidate.json", size: $manifest_size, sha256: $digest}] | sort_by(.name)))
  ' "$1" >/dev/null
}

if [[ $draft == true ]]; then
  gh api "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" > "$work/before-publish.json"
  jq -e --arg candidate "$CANDIDATE_TAG" --arg commit "$source_commit" \
    '.draft and .tag_name == $candidate and .target_commitish == $commit' "$work/before-publish.json" >/dev/null
  verify_hosted_assets "$work/before-publish.json"
  gh api --method PATCH "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" \
    -f "tag_name=$release_tag" -f "target_commitish=$source_commit" -f "name=Koxora $version" \
    -F "body=@$work/assets/release-notes.md" -F draft=false -F prerelease=false -f make_latest=true >/dev/null
fi
gh api "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" > "$work/public.json"
jq -e --arg tag "$release_tag" --arg commit "$source_commit" \
  '.draft == false and .prerelease == false and .tag_name == $tag and .target_commitish == $commit' "$work/public.json" >/dev/null
verify_hosted_assets "$work/public.json"
jq -j '.body' "$work/public.json" > "$work/published-notes.md"
cmp --silent "$work/assets/release-notes.md" "$work/published-notes.md"
ref="refs/tags/$release_tag"
remote_commit=$(git ls-remote --tags origin "$ref" "$ref^{}" | awk -v tag="$ref" '
  $2 == tag { direct = $1 }
  $2 == tag "^{}" { peeled = $1 }
  END { print peeled ? peeled : direct }
')
[[ $remote_commit == "$source_commit" ]]
while IFS=$'\t' read -r name sha256; do
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --retry 4 --retry-all-errors --output "$work/public-asset" \
    "https://github.com/$GITHUB_REPOSITORY/releases/download/$release_tag/$name"
  printf '%s  %s\n' "$sha256" "$work/public-asset" | sha256sum --check --status
done < <(jq -r '.assets[] | [.name, .sha256] | @tsv' "$work/approved.json")

published_at=$(jq -er .published_at "$work/public.json")
write_download_catalog "$published_at" "$work/stage/website/release-notes.json"
incoming="$CANDIDATE_TAG-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
[[ $incoming =~ ^candidate-[A-Za-z0-9.-]+$ ]]
"${ssh_target[@]}" "mkdir -p -- $KOXORA_PROD_ROOT/incoming && mkdir -- $KOXORA_PROD_ROOT/incoming/$incoming"
tar -cf - -C "$work/stage" . | "${ssh_target[@]}" "tar -xf - --no-same-owner -C $KOXORA_PROD_ROOT/incoming/$incoming"
previous=$("${ssh_target[@]}" bash -s -- "$KOXORA_PROD_ROOT" activate "$incoming" "$release_tag" < "$tool_dir/static-snapshot.sh")

check_live() {
  local url=$1 file=$2 expected_media=${3:-} redirect=${4:-follow} response media
  local options=(--fail --silent --show-error --proto '=https' --proto-redir '=https'
    --max-time 30 --header 'Cache-Control: no-cache')
  if [[ -z $expected_media && $redirect == follow ]]; then options+=(--location); fi
  for attempt in 1 2 3 4; do
    if response=$(curl "${options[@]}" --output "$work/live" --write-out '%{http_code} %{content_type}' "$url") &&
      [[ ${response%% *} == 200 ]] && cmp --silent "$file" "$work/live"; then
      media=${response#* }
      if [[ -z $expected_media || ${media%%;*} == "$expected_media" ]]; then return 0; fi
    fi
    sleep "$((attempt * 2))"
  done
  printf 'The approved snapshot was not served at %s\n' "$url" >&2
  return 1
}

if ! (check_live "$KOXORA_UPDATE_URL" "$work/stage/desktop/latest.json" &&
      check_live "$KOXORA_APT_INDEX_URL" "$work/stage/apt/dists/stable/InRelease" &&
      check_live "${apt_base_url}koxora-archive-keyring.gpg" "$archive_keyring" '' direct &&
      check_live "$KOXORA_STUDIO_URL" "$work/stage/studio/index.html" &&
      check_live "$KOXORA_RELEASE_NOTES_URL" "$work/stage/website/release-notes.json" application/json); then
  [[ $previous == none || $previous =~ ^releases/v[0-9]+\.[0-9]+\.[0-9]+$ ]]
  "${ssh_target[@]}" bash -s -- "$KOXORA_PROD_ROOT" restore "$release_tag" "$previous" < "$tool_dir/static-snapshot.sh"
  printf 'The previous static snapshot was restored. The verified GitHub release is still published.\n' >&2
  exit 1
fi

printf 'Release %s is live on GitHub, APT, the desktop feed, Studio and the website catalog.\n' "$version"
