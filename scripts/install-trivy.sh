#!/usr/bin/env bash
# Installs the pinned Trivy on a runner of GitHub.
set -euo pipefail
cd "$(mktemp -d)"
curl --fail --silent --show-error --location --retry 3 -o trivy.tar.gz https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz
echo 'c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6  trivy.tar.gz' | sha256sum --check
tar -xzf trivy.tar.gz -C ~/.cargo/bin trivy
