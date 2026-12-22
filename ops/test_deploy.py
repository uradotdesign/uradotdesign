"""Exercise the release script with temporary state and simulated services."""

import gzip
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest


OLD = 'a' * 40
NEW = 'b' * 40
SCRIPT = pathlib.Path(__file__).with_name('ura-deploy.sh').read_text(encoding='utf-8')
STUBS = r"""
flock() { :; }
install() { mkdir -p "${!#}"; }
chmod() { :; }
git() {
  case "$1" in
    rev-parse) echo "$sha" ;;
    ls-files) echo fixture ;;
  esac
}
docker() {
  echo "$*" >> calls
  case "$1 ${2:-}" in
    'image inspect')
      if [[ "$*" == *design.ura.backend* ]]; then
        if [[ "$failure" == backend ]]; then echo stale; else cat backend-hash; fi
      else echo "$sha"; fi ;;
    'inspect directus_cms') if [[ "$*" == *Health* ]]; then echo healthy; else echo "$sha"; fi ;;
    'image tag') [[ "$failure" != tag ]] ;;
    'compose -f') echo '{"services":{"directus":{"image":"test-cms"},"astro":{"environment":{"PORT":"4321"}}}}' ;;
    'load '*) cat >/dev/null ;;
  esac
}
curl() {
  case "${!#}" in
    https:*) [[ "$failure" != public && "$failure" != rollback ]] ;;
    *) [[ "$failure" != candidate ]] ;;
  esac
}
nginx() { :; }
systemctl() {
  if [[ "$failure" == rollback && -f reloaded ]]; then return 1; fi
  touch reloaded
}
"""


class DeployTests(unittest.TestCase):
    def run_release(self, failure, port='4322'):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            for name, value in [('active-port', port), ('active-revision', OLD),
                                ('upstream', 'upstream ura_astro { server 127.0.0.1:4322; }'),
                                ('fixture', 'test')]:
                (root / name).write_text(value)
            script = SCRIPT.replace('/var/www/ura-prototype/uradotdesign', '.') \
                .replace('/var/lib/ura-deploy', '.').replace('/var/lib/ura-assets', './assets') \
                .replace('/etc/nginx/conf.d/ura-upstream.conf', './upstream') \
                .replace('/run/lock/ura-deploy.lock', './lock') \
                .replace('/usr/local/sbin/ura-backup', 'false')
            # Match the unchanged backend path so no CMS migration is needed.
            setup = 'sha256sum fixture | sha256sum | cut -d " " -f1 > backend-hash\n'
            setup += 'python3() { "$interpreter" "$@"; }\ninterpreter=$3\nfailure=$2\n'
            result = subprocess.run(
                [shutil.which('bash'), '-c', STUBS + setup + script, 'deploy', NEW, failure,
                 pathlib.Path(sys.executable).as_posix()],
                cwd=root, input=gzip.compress(b'images'), capture_output=True,
                timeout=30,
            )
            self.assertEqual(result.returncode == 0, failure == '', result.stderr)
            self.assertFalse((root / 'runtime.env').exists())
            self.assertFalse(list(root.glob('*.next')))
            expected = port if failure else '4323'
            self.assertEqual((root / 'active-port').read_text().strip(), expected)
            self.assertEqual((root / 'active-revision').read_text().strip(), OLD if failure else NEW)
            self.assertIn(':4322;' if failure else ':4323;', (root / 'upstream').read_text())
            calls = (root / 'calls').read_text() if (root / 'calls').exists() else ''
            self.assertNotIn('rm -f ura_astro_4322', calls)
            return calls

    def test_success(self):
        self.assertIn('image tag', self.run_release(''))

    def test_wrong_backend_image_stops_before_switch(self):
        self.assertNotIn('rm -f', self.run_release('backend'))

    def test_failure_restores_previous_slot_and_markers(self):
        for failure in ['candidate', 'public', 'tag']:
            with self.subTest(failure=failure):
                self.assertEqual(self.run_release(failure).count('rm -f ura_astro_4323'), 2)

    def test_failed_rollback_reload_retains_both_slots(self):
        self.assertEqual(self.run_release('rollback').count('rm -f ura_astro_4323'), 1)

    def test_inconsistent_state_stops_before_docker(self):
        self.assertEqual(self.run_release('mismatch', '4323'), '')
