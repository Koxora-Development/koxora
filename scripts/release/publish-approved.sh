#!/usr/bin/env bash
set -euo pipefail
umask 077

[[ ${GITHUB_REF:-} == refs/heads/main && ${GITHUB_EVENT_NAME:-} == workflow_dispatch && ${KOXORA_PUBLISH_ENABLED:-} == yes ]]
[[ ${CANDIDATE_ID:-} =~ ^[1-9][0-9]*$ && ${APPROVED_SHA256:-} =~ ^[a-f0-9]{64}$ &&
   ${CANDIDATE_TAG:-} =~ ^candidate-[0-9]+\.[0-9]+\.[0-9]+-[0-9]+-[0-9]+$ ]]
: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}"
[[ $GITHUB_REPOSITORY =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]
if [[ $# != 2 || ( $1 != prepare && $1 != publish ) || -z $2 ]]; then
  printf 'Usage: %s <prepare|publish> STAGING_DIRECTORY\n' "$0" >&2
  exit 1
fi
operation=$1
staging=$2
assets="$staging/assets"

tool_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d "${RUNNER_TEMP:-/tmp}/koxora-publication.XXXXXX")
trap 'rm -rf -- "$work"' EXIT

gh api "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" > "$work/release.json"
tag=$(jq -er .tag_name "$work/release.json")
draft=$(jq -er '.draft | tostring' "$work/release.json")
[[ $tag == "$CANDIDATE_TAG" || $draft == false ]]
if [[ $operation == prepare ]]; then
  mkdir -- "$staging"
  mkdir -- "$assets"
  gh release download --repo "$GITHUB_REPOSITORY" "$tag" --dir "$assets" --pattern '*'
fi
node "$tool_dir/verify-candidate.mjs" verify "$assets" "$APPROVED_SHA256" "$CANDIDATE_TAG" "$CANDIDATE_ID" > "$work/approved.json"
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
    # Never replace a signed Windows or macOS update channel with test builds.
    if [[ $profile != full ]] &&
      ! jq -e --arg profile "$profile" --arg prefix "Koxora_${latest#v}_test_" '
        .assets | type == "array" and length > 0 and all(.[];
          (.name | type == "string") and
          ((.name | test("\\.(exe|msi|dmg|app\\.tar\\.gz)(\\.sig)?$"; "i") | not) or
            ($profile == "linux-with-tests" and
             (.name == ($prefix + "x64.exe") or .name == ($prefix + "x64.msi") or
              .name == ($prefix + "universal.dmg")))))' "$work/latest.json" >/dev/null; then
      echo 'A previous signed Windows or macOS package requires the full profile.' >&2
      exit 1
    fi
  fi
elif ! grep -Fq 'HTTP 404' "$work/latest-error"; then
  cat "$work/latest-error" >&2
  exit 1
fi

verify_hosted_assets() {
  jq -e \
    --arg digest "$APPROVED_SHA256" --argjson manifest_size "$(wc -c < "$assets/candidate.json")" \
    --slurpfile approved "$work/approved.json" '
    (([.assets[] | {name, size, sha256: (.digest | sub("^sha256:"; ""))}] | sort_by(.name)) ==
      ($approved[0].assets + [{name: "candidate.json", size: $manifest_size, sha256: $digest}] | sort_by(.name)))
  ' "$1" >/dev/null
}

verify_hosted_assets "$work/release.json"
jq --arg manifestSha256 "$APPROVED_SHA256" \
  '{candidateTag, releaseId, releaseTag, sourceCommit, $manifestSha256}' \
  "$work/approved.json" > "$work/approval.json"

if [[ $operation == prepare ]]; then
  mkdir -- "$work/apt" "$work/studio" "$work/gpg"
  tar -xzf "$assets/apt-repository.tar.gz" -C "$work/apt" --no-same-owner --no-same-permissions
  tar -xzf "$assets/studio-web.tar.gz" -C "$work/studio" --no-same-owner --no-same-permissions
  test -s "$work/studio/index.html"
  debs=("$assets"/*.deb)
  cmp --silent "${debs[0]}" "$work/apt/pool/main/k/koxora/koxora_${version}_amd64.deb"
  archive_keyring="$work/apt/koxora-archive-keyring.gpg"
  gpgv --keyring "$archive_keyring" "$work/apt/dists/stable/InRelease"
  # Require one archive primary key in the verified public keyring.
  gpg --no-options --homedir "$work/gpg" --batch --with-colons --show-keys "$archive_keyring" |
    awk -F: '$1 == "pub" { count++ } END { exit (count != 1) }'
  cp -- "$work/approval.json" "$staging/approval.json"
  exit
fi

# The preceding workflow step attested this manifest and its release identity.
cmp --silent "$work/approval.json" "$staging/approval.json"
if [[ $draft == true ]]; then
  gh api "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" > "$work/before-publish.json"
  jq -e --arg candidate "$CANDIDATE_TAG" --arg commit "$source_commit" \
    '.draft and .tag_name == $candidate and .target_commitish == $commit' "$work/before-publish.json" >/dev/null
  verify_hosted_assets "$work/before-publish.json"
  gh api --method PATCH "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" \
    -f "tag_name=$release_tag" -f "target_commitish=$source_commit" -f "name=Koxora $version" \
    -F "body=@$assets/release-notes.md" -F draft=false -F prerelease=false -f make_latest=true >/dev/null
fi
gh api "repos/$GITHUB_REPOSITORY/releases/$CANDIDATE_ID" > "$work/public.json"
jq -e --arg tag "$release_tag" --arg commit "$source_commit" \
  '.draft == false and .prerelease == false and .tag_name == $tag and .target_commitish == $commit' "$work/public.json" >/dev/null
verify_hosted_assets "$work/public.json"
jq -j '.body' "$work/public.json" > "$work/published-notes.md"
cmp --silent "$assets/release-notes.md" "$work/published-notes.md"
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
done < <(jq -r --arg digest "$APPROVED_SHA256" \
  '.assets + [{name: "candidate.json", sha256: $digest}] | .[] | [.name, .sha256] | @tsv' "$work/approved.json")

printf 'Release %s is published on GitHub.\n' "$release_tag"
