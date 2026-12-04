# Deploy boundary

The `deploy-files.yml` and `deploy-update.yml` workflows split each deployment
into a build job and a deploy job.

The build job runs repository code with no secrets or OIDC token. It uploads
the deploy-ready artifact with a `SHA256SUMS` manifest and reports the digest.
The deploy job runs in the `dev` or `production` environment, obtains a short-
lived Cloudflare token through `cloudflare-token.sh`, checks out only this
directory, verifies the artifact digest, installs the pinned Wrangler CLI, and
runs the matching `deploy-*.sh` script.

The deploy scripts treat the artifact as data. They accept only the destinations
pinned in `targets/` and refuse an artifact whose resolved configuration differs
from those targets. Keep deployment jobs limited to these reviewed scripts.

The production update feed deploy runs only on `production`. Before promoting
`dev`, confirm the `deploy-files` job is green on the commit being promoted and
review any changes under `targets/`. A rollback fast-forwards `production` to
the previous commit and redeploys its pinned Worker configuration.
