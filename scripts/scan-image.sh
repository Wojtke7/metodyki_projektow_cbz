#!/bin/bash
# Scans one local Docker image with Trivy (vulnerabilities only, so no secrets can appear in logs).
# Usage: scripts/scan-image.sh <image>
# 1. Report: every CRITICAL and HIGH finding (added to the job summary in GitHub Actions).
# 2. Gate: fails when a CRITICAL or HIGH finding has a fix available and is not listed in
#    .trivyignore.yaml.
set -euo pipefail
IMAGE="${1:?image name required}"
# Pinned by digest: a tag can be moved, a digest cannot (trivy 0.77.0).
TRIVY="aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

trivy() {
  docker run --rm \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v trivy-cache:/root/.cache \
    -v "$ROOT/.trivyignore.yaml:/ignore.yaml:ro" \
    "$TRIVY" image --quiet --scanners vuln --severity CRITICAL,HIGH "$@"
}

report="$(trivy "$IMAGE")"
echo "$report"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  printf '<details><summary>Trivy: %s</summary>\n\n```text\n%s\n```\n\n</details>\n' \
    "$IMAGE" "$report" >>"$GITHUB_STEP_SUMMARY"
fi

echo "--- Gate: fixable CRITICAL and HIGH findings ---"
trivy --ignore-unfixed --ignorefile /ignore.yaml --exit-code 1 "$IMAGE"
