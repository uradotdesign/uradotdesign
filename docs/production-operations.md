# Production release checks

Install reviewed files from `ops/` as root under the deployment lock. Keep
backups outside the checkout. The SSH entry point is `/usr/local/bin/ura-ssh-command`.
The other helpers are in `/usr/local/sbin`. Drop the shell suffix and the
Python suffix on `ura-health` and `ura-recovery-test`. Preserve ownership and
modes. Run the operational tests on Linux before installation.

## Website-only deploys

The read-only SSH command `backend` returns a fingerprint only if the running
CMS is healthy, its image matches its tag and the verified build label matches
the saved fingerprint. Missing or different values make CI build and send
both images. The deployment checks the image again before replacing a slot.
Keep the two input lists in CI and the deployment helper synchronized. A
backend release takes a verified backup before applying the Compose update.
Use a full backend release after changing private runtime configuration.

## Media and Redis

Use the Nginx configuration in `ops/nginx/ura.design.conf` and validate with
`nginx -t` before reloading. Verify one public versioned WebP, an original and
a cookie-bearing request. Only the versioned anonymous derivative should
receive the longer lifetime. The website caches the file index for five
minutes and falls back to short-lived URLs if it cannot read the index.

Run `docker exec -i directus_cms node --input-type=module - < scripts/tune-editor-flows.mjs`
for existing installations. It keeps the publish schedule, status, operations
and other flows intact. Test scheduled publishing on an isolated restore with
outbound email disabled.

## Flow history

Install the backup script, service and health check together. Reload systemd
and start `ura-backup.service` to initialize the daily retention marker.
The daily job takes a verified encrypted backup before expiring Directus
flow executions older than 45 days in UTC. It keeps configuration changes,
editorial revisions and versioned or nested records. Manual backups, deploys
and `--verify` do not run retention. The existing 14-archive rotation applies
independently, so earlier snapshots can contain expired history.

Check `journalctl -u ura-backup.service` for the deleted row count and any
errors. Production health checks alert if the last successful cleanup is
over 27 hours old. Regular PostgreSQL autovacuum can reuse freed space.

Keep the private network limited to this stack. Provision a random URL-safe
`REDIS_PASSWORD` and matching `REDIS_URL` in the root-only environment file.
Coordinate Redis, both website slots and Directus together. Test anonymous
rejection and authenticated reads, writes and cache invalidation. Restore the
previous environment and recreate the affected services together if a
credential change fails. The isolated recovery script uses fresh credentials.

The website emits aggregated HTML cache counts and elapsed milliseconds per
route family every 15 minutes when requests arrive. Inspect `[html-cache]`
lines in the active Astro container logs. Counts exclude private requests.
The production health workflow reports disk space, Redis pressure, rejected
writes, persistence failures, missing scheduler heartbeats and overdue drafts.

## Image retention

`python3 ops/ura-retain-images.py` lists candidate tags. Review the list before
passing `--apply`. Only single-tag website revisions older than 30 days and
unused by any container are eligible. Named rollback images, shared images,
CMS images, volumes and backup archives are excluded. Never use host-wide
pruning on this shared server.
