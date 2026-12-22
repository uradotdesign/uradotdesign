#!/usr/bin/env bash
# Private encrypted checkpoints. Briefly quiesce the CMS for a consistent snapshot.
set -euo pipefail
umask 077
if [ "${URA_DEPLOY_LOCK_HELD:-0}" != 1 ]; then
  exec 8>/run/lock/ura-deploy.lock
  flock -w 1200 8
fi
exec 9>/run/lock/ura-backup.lock
flock -w 900 9 || { echo 'Another backup did not finish within 15 minutes' >&2; exit 1; }
repo=/var/www/ura-prototype/uradotdesign
root=/var/backups/ura
install -d -m 700 "$root" /etc/ura
if [ ! -f /etc/ura/backup.agekey ]; then
  age-keygen -o /etc/ura/backup.agekey 2>/dev/null
fi
work=$(mktemp -d "$root/.work.XXXXXXXX")
partial=''
resume_cms=false
restore_container="ura-backup-verify-$$"
cleanup() {
  if $resume_cms; then docker start directus_cms >/dev/null || echo 'CRITICAL: restart directus_cms manually' >&2; fi
  docker rm -f "$restore_container" >/dev/null 2>&1 || true
  case "$work" in /var/backups/ura/.work.*) rm -rf -- "$work" ;; esac
  case "$partial" in /var/backups/ura/ura-*.tar.age.partial) rm -f -- "$partial" ;; esac
}
trap cleanup EXIT

if [ "${1:-}" = --verify ]; then
  latest=$(find "$root" -maxdepth 1 -name 'ura-*.tar.age' -type f | sort | tail -1)
  test -n "$latest"
  age -d -i /etc/ura/backup.agekey "$latest" | tar -xf - -C "$work"
else
  command -v rsync >/dev/null
  # Pre-copy online; checksummed reconciliation under quiescence handles replacements,
  # removals, and same-size/same-mtime edits. The CMS is the sole application writer.
  uploads=$(docker inspect directus_cms --format '{{range .Mounts}}{{if eq .Destination "/directus/uploads"}}{{.Source}}{{end}}{{end}}')
  test -d "$uploads"
  mkdir "$work/uploads"
  cp -a "$uploads/." "$work/uploads/"
  test "$(docker inspect directus_cms --format '{{.State.Running}}')" = true
  resume_cms=true
  docker stop --timeout 120 directus_cms >/dev/null
  test "$(docker inspect directus_cms --format '{{.State.ExitCode}}')" != 137 || { echo 'CMS required forced shutdown; refusing snapshot' >&2; exit 1; }
  date -u +%FT%TZ > "$work/quiesced-at"
  rsync -a --checksum --delete "$uploads/" "$work/uploads/"
  docker exec directus_postgres sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$work/database.dump"
  docker exec directus_postgres sh -ec 'pg_dumpall -U "$POSTGRES_USER" --globals-only' > "$work/roles.sql"
  # Hash the frozen copy before accepting it; originals are no longer consulted.
  (cd "$work"; find uploads -type f -print0 | sort -z | xargs -0 -r sha256sum > uploads.sha256)
  docker start directus_cms >/dev/null
  resume_cms=false
  date -u +%FT%TZ > "$work/resumed-at"
  cp "$repo/.env" "$work/environment"
  cp "$repo/docker-compose.prod.yml" "$work/compose.yml"
  extensions=$(docker inspect directus_cms --format '{{range .Mounts}}{{if eq .Destination "/directus/extensions"}}{{.Source}}{{end}}{{end}}')
  test -d "$extensions"
  cp -a "$extensions" "$work/extensions"
  cp /etc/nginx/sites-available/ura.design "$work/nginx.conf"
  # The checkout can already be at a candidate revision during deployment.
  # Record the serving release so the bundle checkout matches the archived app.
  cp /var/lib/ura-deploy/active-revision "$work/revision"
  grep -Eq '^[a-f0-9]{40}$' "$work/revision"
  git -C "$repo" cat-file -e "$(cat "$work/revision")^{commit}"
  docker inspect directus_cms directus_postgres ura_redis --format '{{.Name}} {{.Image}}' > "$work/images.txt"
  # Recovery does not depend on an available registry or the original checkout.
  port=$(cat /var/lib/ura-deploy/active-port)
  docker inspect "ura_astro_$port" directus_cms directus_postgres ura_redis > "$work/containers.json"
  docker image inspect ura-recovery-nginx >/dev/null
  docker inspect "ura_astro_$port" directus_cms directus_postgres ura_redis --format '{{.Image}}' > "$work/image-ids"
  docker image inspect ura-recovery-nginx --format '{{.Id}}' >> "$work/image-ids"
  docker save $(sort -u "$work/image-ids") | gzip -1 > "$work/images.tar.gz"
  git -C "$repo" bundle create "$work/source.bundle" --all
  mkdir -p "$work/host/etc/nginx/snippets" "$work/host/etc/nginx/conf.d" "$work/host/etc/letsencrypt/live" "$work/host/usr/local/sbin"
  cp /etc/nginx/snippets/{security-headers,proxy-privacy}.conf "$work/host/etc/nginx/snippets/"
  cp /etc/nginx/conf.d/ura-upstream.conf "$work/host/etc/nginx/conf.d/"
  cp /etc/letsencrypt/{options-ssl-nginx.conf,ssl-dhparams.pem} "$work/host/etc/letsencrypt/"
  cp -aL /etc/letsencrypt/live/{ura.design,cms.ura.design} "$work/host/etc/letsencrypt/live/"
  cp /usr/local/sbin/ura-{backup,deploy,health,ci-operation} "$work/host/usr/local/sbin/"
  cp /usr/local/sbin/ura_monitor.py "$work/host/usr/local/sbin/"
  mkdir -p "$work/host/usr/local/bin" "$work/host/etc/sudoers.d" "$work/host/var/lib"
  cp /usr/local/bin/ura-ssh-command "$work/host/usr/local/bin/"
  cp /etc/sudoers.d/ura-deploy "$work/host/etc/sudoers.d/"
  cp -a /var/lib/ura-deploy "$work/host/var/lib/"
  cp /home/uradeploy/.ssh/authorized_keys "$work/host/deploy-authorized-keys"
  id uradeploy > "$work/host/deploy-account.txt"
  git -C "$repo" remote get-url origin > "$work/host/git-origin"
  cp -a /var/lib/ura-assets "$work/host/assets"
  cp -a /etc/systemd/system/ura-backup.{service,timer} "$work/host/"
  nginx -V > "$work/nginx-version.txt" 2>&1
  (cd "$work"; find . -type f ! -name manifest.sha256 -print0 | sort -z | xargs -0 -r sha256sum > manifest.sha256)
fi

if [ -f "$work/manifest.sha256" ]; then
  (cd "$work"; sha256sum --check --quiet manifest.sha256)
fi
if [ -f "$work/uploads.sha256" ]; then
  (cd "$work"; sha256sum --check --quiet uploads.sha256)
elif [ "${1:-}" = --verify ]; then
  echo 'Legacy archive: file presence can be checked, snapshot consistency cannot be certified.' >&2
  exit 1
fi

# Restore a fresh database with no network access, never the production database.
image=$(docker inspect directus_postgres --format '{{.Image}}')
docker run -d --name "$restore_container" --network none --memory 512m --cpus 0.5 \
  --log-driver local -v "$work/restoredb:/var/lib/postgresql" \
  -e POSTGRES_HOST_AUTH_METHOD=trust "$image" >/dev/null
for attempt in $(seq 1 60); do
  if docker exec "$restore_container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec -i "$restore_container" pg_restore -U postgres -d postgres --no-owner --no-acl --exit-on-error < "$work/database.dump"
docker exec "$restore_container" psql -U postgres -d postgres -Atc "SELECT count(*) FROM directus_collections" | grep -Eq '^[1-9][0-9]*$'
docker exec "$restore_container" psql -U postgres -d postgres -Atc "SELECT filename_disk FROM directus_files WHERE storage='local' AND filename_disk IS NOT NULL" > "$work/files.txt"
while IFS= read -r file; do
  case "$file" in */*|..*) echo 'Unsafe upload filename in restore' >&2; exit 1 ;; esac
  test -f "$work/uploads/$file" || { echo 'Backup is missing a referenced upload' >&2; exit 1; }
done < "$work/files.txt"

if [ "${1:-}" != --verify ]; then
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  recipient=$(age-keygen -y /etc/ura/backup.agekey)
  partial="$root/ura-$stamp.tar.age.partial"
  tar --exclude=./restoredb -C "$work" -cf - . | age -r "$recipient" -o "$partial"
  age -d -i /etc/ura/backup.agekey "$partial" | tar -tf - >/dev/null
  mv "$partial" "$root/ura-$stamp.tar.age"
  # Retain the newest 14 successful backups. Legacy/manual checkpoints are untouched.
  find "$root" -maxdepth 1 -name 'ura-*.tar.age' -type f | sort -r | tail -n +15 | while IFS= read -r expired; do rm -- "$expired"; done
  date -u +%s > "$root/last-success"
fi
date -u +%s > "$root/last-restore-success"
echo 'Ura backup and isolated restore checks passed.'

if [ "${1:-}" = --daily ]; then
  # Only the daily timer opts in, after a verified backup and under both locks.
  docker exec -i directus_postgres sh -ec 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'FLOW_RETENTION'
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '90s';
SET LOCAL TIME ZONE 'UTC';
-- Directus links execution details through the activity FK. Fail closed if
-- an upgrade changes the cascade relied on by this maintenance operation.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'activity'
    WHERE c.conrelid = 'public.directus_revisions'::regclass
      AND c.confrelid = 'public.directus_activity'::regclass
      AND c.conkey = ARRAY[a.attnum] AND c.confdeltype = 'c' AND c.convalidated
  ) THEN
    RAISE EXCEPTION 'Expected the Directus revision activity cascade';
  END IF;
END $$;

-- The scheduler can also record an activity without a revision. Preserve all
-- configuration edits and skip unexpected mixed, nested or versioned history.
DELETE FROM public.directus_activity a
WHERE a.action = 'run' AND a.collection = 'directus_flows'
  AND a.timestamp < now() - interval '45 days'
  AND NOT EXISTS (
    SELECT FROM public.directus_revisions r
    WHERE r.activity = a.id AND (
      r.collection IS DISTINCT FROM a.collection OR r.item IS DISTINCT FROM a.item
      OR r.version IS NOT NULL OR r.parent IS NOT NULL
      OR EXISTS (SELECT FROM public.directus_revisions child WHERE child.parent = r.id)
    )
  );
COMMIT;
FLOW_RETENTION
  date -u +%s > "$root/last-flow-retention"
fi
