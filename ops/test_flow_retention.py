"""Run the production query against disposable PostgreSQL tables."""
from pathlib import Path
import shutil
import tempfile
import subprocess
import unittest


SCRIPT = Path(__file__).with_name('ura-backup.sh').read_text()
QUERY = SCRIPT.split("<<'FLOW_RETENTION'\n", 1)[1].split('\nFLOW_RETENTION', 1)[0]
FIXTURE = """
CREATE TABLE directus_activity (
    id integer PRIMARY KEY, collection text DEFAULT 'directus_flows',
    action text DEFAULT 'run', item text DEFAULT 'scheduled',
    timestamp timestamptz DEFAULT now() - interval '46 days'
);
CREATE TABLE directus_revisions (
    id integer PRIMARY KEY, activity integer REFERENCES directus_activity ON DELETE CASCADE,
    collection text DEFAULT 'directus_flows', item text DEFAULT 'scheduled',
    version uuid, parent integer REFERENCES directus_revisions
);
INSERT INTO directus_activity(id) SELECT generate_series(1, 10);
UPDATE directus_activity SET timestamp = now() - interval '44 days' WHERE id = 3;
UPDATE directus_activity SET action = 'update' WHERE id = 4;
UPDATE directus_activity SET collection = 'posts' WHERE id = 5;
INSERT INTO directus_revisions(id, activity) SELECT id, id FROM directus_activity WHERE id <> 2;
INSERT INTO directus_revisions(id, activity, collection) VALUES (11, 6, 'posts');
UPDATE directus_revisions SET parent = 7 WHERE id = 8;
UPDATE directus_revisions SET version = '11111111-1111-1111-1111-111111111111' WHERE id = 9;
UPDATE directus_revisions SET item = 'other' WHERE id = 10;
"""
CHECK = """
DO $$
BEGIN
    IF (SELECT array_agg(id ORDER BY id) FROM directus_activity)
        IS DISTINCT FROM ARRAY[3,4,5,6,7,8,9,10]
        OR (SELECT array_agg(id ORDER BY id) FROM directus_revisions)
        IS DISTINCT FROM ARRAY[3,4,5,6,7,8,9,10,11] THEN
        RAISE EXCEPTION 'Unexpected flow retention results';
    END IF;
END $$;
"""


class FlowRetentionTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which('pg_virtualenv'), 'requires an isolated PostgreSQL cluster')
    def test_only_old_executions_expire(self):
        subprocess.run(
            ['pg_virtualenv', 'psql', '-X', '-v', 'ON_ERROR_STOP=1'],
            input=FIXTURE + QUERY + CHECK + QUERY + CHECK, text=True, check=True,
        )

    def test_daily_only_and_success_marker(self):
        tail = SCRIPT[SCRIPT.index('if [ "${1:-}" = --daily ]; then'):]
        self.assertGreater(SCRIPT.index(tail), SCRIPT.index('last-restore-success'))
        for mode, result, expected in [('', 0, False), ('--verify', 0, False),
                                       ('--daily', 1, False), ('--daily', 0, True)]:
            with tempfile.TemporaryDirectory() as root:
                run = subprocess.run(
                    ['bash', '-ec', 'docker() { cat >/dev/null; return "$result"; }\n' + tail,
                     'backup', mode], env={'root': root, 'result': str(result)},
                )
                self.assertEqual(run.returncode, result)
                self.assertEqual(Path(root, 'last-flow-retention').exists(), expected)
