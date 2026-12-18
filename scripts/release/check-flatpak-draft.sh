#!/usr/bin/env bash
# No signing credentials here. Only this job needs access to unpublished drafts.
set -euo pipefail
umask 077
[[ $GITHUB_REF == refs/heads/main && $GITHUB_EVENT_NAME == workflow_dispatch ]]
[[ $CANDIDATE_ID =~ ^[1-9][0-9]*$ && $APPROVED_SHA256 =~ ^[a-f0-9]{64}$ ]]
[[ $CANDIDATE_TAG =~ ^candidate-[0-9]+\.[0-9]+\.[0-9]+-([1-9][0-9]*)-([1-9][0-9]*)$ ]]
run_id=${BASH_REMATCH[1]}
attempt=${BASH_REMATCH[2]}
api="repos/$GITHUB_REPOSITORY"
environment="$api/environments/release-production"
gh api "$api/branches/main" | jq -e '.protected == true' >/dev/null
gh api "$environment" | jq -e '
  .can_admins_bypass == false and .deployment_branch_policy.custom_branch_policies == true and
  any(.protection_rules[]; .type == "required_reviewers" and (.reviewers | length > 0))
' >/dev/null
gh api "$environment/deployment-branch-policies" | jq -e '
  .total_count == 1 and .branch_policies[0].name == "main" and .branch_policies[0].type == "branch"
' >/dev/null

work=$(mktemp -d "$RUNNER_TEMP/flatpak-review.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
gh api "$api/actions/runs/$run_id" > "$work/run.json"
# A retry can reuse the original draft and runtime artifact.
jq -e --arg repo "$GITHUB_REPOSITORY" --argjson attempt "$attempt" '
  .head_repository.full_name == $repo and .event == "workflow_dispatch" and .head_branch == "main" and
  .path == ".github/workflows/release-candidate.yml" and .conclusion == "success" and
  .status == "completed" and .run_attempt >= $attempt
' "$work/run.json" >/dev/null
git merge-base --is-ancestor "$(jq -er .head_sha "$work/run.json")" "$GITHUB_SHA"
gh api "$api/releases/$CANDIDATE_ID" > "$work/draft.json"
jq -e --arg tag "$CANDIDATE_TAG" --arg sha "sha256:$APPROVED_SHA256" '
  .draft == true and .tag_name == $tag and
  any(.assets[]; .name == "candidate.json" and .digest == $sha and .size <= 32768)
' "$work/draft.json" >/dev/null
gh release download --repo "$GITHUB_REPOSITORY" "$CANDIDATE_TAG" --pattern '*' --dir "$work/assets"
node scripts/release/verify-candidate.mjs verify "$work/assets" "$APPROVED_SHA256" \
  "$CANDIDATE_TAG" "$CANDIDATE_ID" > "$work/verified.json"
source_commit=$(jq -er 'select(.schemaVersion == 2) | .sourceCommit' "$work/verified.json")
[[ $source_commit == "$(jq -er .target_commitish "$work/draft.json")" ]]
git merge-base --is-ancestor "$source_commit" "$GITHUB_SHA"
# Pass the small digest-bound manifest only. The next runner independently
# downloads the original runtime artifact with a read-only token.
printf 'manifest=%s\nrun_id=%s\n' "$(base64 -w0 "$work/assets/candidate.json")" "$run_id" >> "$GITHUB_OUTPUT"
{
  printf 'Review draft %s (%s) before approving Flatpak signing.\n\n' "$CANDIDATE_ID" "$CANDIDATE_TAG"
  printf 'Source `%s`\n\nManifest SHA-256 `%s`\n\n' "$source_commit" "$APPROVED_SHA256"
  printf 'OSTree commit `%s`\n' "$(jq -er .flatpakInput.commit "$work/verified.json")"
} >> "$GITHUB_STEP_SUMMARY"
