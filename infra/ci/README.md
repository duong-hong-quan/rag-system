The actual CI workflow lives at `.github/workflows/ci.yml` (GitHub Actions
only runs workflows from that path). This directory is reserved for
CI-related scripts/config that aren't GitHub-Actions-specific (e.g. a local
`act` config, or shared lint config referenced by the workflow) as the
project grows.
