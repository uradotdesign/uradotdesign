#!/usr/bin/env bash
set -euo pipefail
cd /var/www/ura-prototype/uradotdesign
case "${1:-}" in
  backend)
    test "$#" = 1
    # Never skip a build based on the checkout alone. Require a healthy
    # container running the expected tagged image and verified inputs.
    expected=$(cat /var/lib/ura-deploy/backend-hash)
    [[ "$expected" =~ ^[a-f0-9]{64}$ ]]
    image=$(docker inspect directus_cms --format '{{.Config.Image}}')
    test "$(docker inspect directus_cms --format '{{.State.Health.Status}}')" = healthy
    test "$(docker inspect directus_cms --format '{{.Image}}')" = "$(docker image inspect "$image" --format '{{.Id}}')"
    test "$(docker image inspect "$image" --format '{{index .Config.Labels "design.ura.backend"}}')" = "$expected"
    echo "$expected"
    ;;
  manifest)
    test "$#" = 1
    bash scripts/prepare-cms-css.sh directus_cms >/dev/null
    cat .cms-build/classes.html
    ;;
  deploy)
    test "$#" = 2
    exec /usr/local/sbin/ura-deploy "$2"
    ;;
  health)
    test "$#" = 1
    exec python3 /usr/local/sbin/ura-health
    ;;
  *) exit 64 ;;
esac
