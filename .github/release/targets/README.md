# Pinned deploy targets

These files are the allow-list for the files and update deployment jobs. Each
`deploy-*.sh` script refuses an artifact whose resolved configuration differs
from a target here, then deploys the pinned configuration.

- `files/` and `update/` hold the complete `wrangler.json` passed to Wrangler.
  The artifact contains only the bundled `index.js`.

Review target changes alongside the deployment code because they control the
Worker names, routes, custom domains, and bindings available to each stage.
