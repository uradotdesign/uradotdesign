import json, pathlib, shutil, subprocess, sys, time

def output(args):
    return subprocess.check_output(args, text=True, stderr=subprocess.DEVNULL).strip()

failures = []
try:
    info = output(['docker', 'exec', 'ura_redis', 'sh', '-ec',
        'if [ -n "$REDIS_PASSWORD" ]; then export REDISCLI_AUTH="$REDIS_PASSWORD"; fi; redis-cli --raw INFO all'])
    stats = dict(line.split(':', 1) for line in info.splitlines() if ':' in line)
    if int(stats['used_memory']) >= int(stats['maxmemory']) * 0.8:
        failures.append('Redis memory exceeds 80% of the configured limit')
    if stats['aof_enabled'] != '1' or any(stats[key] != 'ok' for key in
            ['aof_last_write_status', 'aof_last_bgrewrite_status']):
        failures.append('Redis persistence error')
    if 'errorstat_OOM' in stats:
        failures.append('Redis has rejected writes due to memory pressure since startup')
except (subprocess.SubprocessError, KeyError, ValueError):
    failures.append('Redis statistics unavailable')
for marker in ('last-success', 'last-restore-success', 'last-flow-retention'):
    try:
        if not 0 <= time.time() - int(pathlib.Path('/var/backups/ura', marker).read_text()) <= 27 * 3600:
            failures.append(marker + ' is overdue')
    except (OSError, ValueError):
        failures.append(marker + ' is missing')
try:
    port = pathlib.Path('/var/lib/ura-deploy/active-port').read_text().strip()
    app = 'ura_astro_' + port
except OSError:
    app = 'uradotdesign-astro-1'
for name in [app, 'directus_cms', 'directus_postgres', 'ura_redis']:
    try:
        data = json.loads(output(['docker', 'inspect', name]))[0]
        if data['State'].get('Health', {}).get('Status') != 'healthy':
            failures.append(name + ' is unhealthy')
    except (subprocess.SubprocessError, ValueError):
        failures.append(name + ' cannot be inspected')
try:
    # A persisted inspection cursor covers delayed or dropped scheduler runs.
    from ura_monitor import inspect_flows
    failures.extend(inspect_flows(output))
except (subprocess.SubprocessError, OSError, ValueError, KeyError):
    failures.append('CMS database or required flows check failed')
try:
    for name in ['ura.design', 'cms.ura.design']:
        subprocess.run(['openssl', 'x509', '-checkend', str(21*86400), '-noout', '-in', f'/etc/letsencrypt/live/{name}/fullchain.pem'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
except subprocess.SubprocessError:
    failures.append('A certificate expires within 21 days')
usage = shutil.disk_usage('/')
if usage.free / usage.total < 0.15:
    failures.append('Host disk free space below 15%')
print(json.dumps({'ok': not failures, 'failures': failures, 'disk_free_gib': round(usage.free / 2**30, 1)}))
sys.exit(bool(failures))
