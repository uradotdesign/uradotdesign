"""Report old website releases. Pass --apply to remove only unused revision tags."""
import argparse
import datetime
import fcntl
import json
import pathlib
import re
import subprocess


def docker(*args):
    return subprocess.check_output(['docker', *args], text=True).strip()


def candidates(images, used, cutoff):
    for image in images:
        if image['Id'] in used:
            continue
        tags = image.get('RepoTags') or []
        if len(tags) != 1 or not re.fullmatch(r'ura-astro:[a-f0-9]{40}', tags[0]):
            continue
        if datetime.date.fromisoformat(image['Created'][:10]) < cutoff:
            yield tags[0]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    with pathlib.Path('/run/lock/ura-deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        containers = docker('ps', '-aq').split()
        used = set(docker('inspect', '--format', '{{.Image}}', *containers).split())
        ids = sorted(set(docker('image', 'ls', '-q', 'ura-astro').split()))
        images = json.loads(docker('image', 'inspect', *ids)) if ids else []
        cutoff = datetime.date.today() - datetime.timedelta(days=30)
        for tag in candidates(images, used, cutoff):
            print(tag)
            if args.apply:
                docker('image', 'rm', '--no-prune', tag)
