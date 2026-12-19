# Unraid and Cloudflare Tunnel deployment

The production topology deliberately has no direct LAN or public application
port. The `app` service has no Compose `ports` entry and is reachable only as
`http://pikkuste-harjutaja:3000` on the named Docker network
`pikkuste-harjutaja-edge`. Cloudflare Tunnel is the only ingress. If LAN access
is added later, bind it to a specific trusted LAN address and reassess the
trusted-proxy/authentication boundary; never add `0.0.0.0:3000:3000`.

## Unraid paths and permissions

The checkout lives at `/mnt/user/appdata/mata-teisendamine-vahemaad` (the
repository name). Its `data/` folder is mounted at `/data` in the container
(compose default `APP_DATA_DIR=./data`; if `.env` sets `APP_DATA_DIR`, it must
point at that same folder).

The compose file sets `MATHS_GAME_DB_FILE=/data/maths-game.sqlite`,
`MATHS_GAME_BACKUP_DIR=/data/backups` and
`SCHOOL_TIMETABLE_FILE=/data/school-timetable.json`. The host data folder must
be writable by container UID/GID 1000. The image runs as the non-root `node`
user, the root filesystem is read-only, and only `/data` plus the bounded `/tmp`
tmpfs are writable.

The checkout also holds two **untracked** things the deploy relies on:
`docker-compose.override.yml` and `backups/`. Never run `git clean` there.

### The school timetable

The children's timetable is private and is not in the repository. Place it as
`data/school-timetable.json` in the checkout (format and a fictional example:
`src/lib/schoolTimetable.example.json`), owned by UID 1000 and readable by the
container. Without it the app runs and simply shows no timetable; the app log
says `School timetable unavailable`. To change the timetable later, replace the
file; the app reads it again when its modification time changes.

The lessons and bell times come from the school's public EduPage timetable.
Which school and which classes is private too, so it lives next to the
timetable in `data/school.json` (inside the container `/data/school.json`, or
`SCHOOL_CONFIG_FILE`), owned by UID 1000 like the timetable. The shape, with
made-up values, is `src/lib/schoolConfig.example.json`:

```json
{
  "school": "example-school",
  "children": {
    "kiur": { "grade": 5, "letter": "a", "schoolYear": "2026/27" },
    "kirsi": { "grade": 2, "letter": "a", "schoolYear": "2026/27" }
  }
}
```

`school` is the EduPage subdomain (`<school>.edupage.org`). Each child's class
is given once, as the grade in one school year plus the class letter; the
sync works out the class for today, moving up a grade every 1 September, so
nothing needs editing when a new school year starts. Without the file the
automatic checks stay off (the app log says so at startup); an invalid file
stops them and the parent's Today view shows why.

The sync script fetches the timetable and rewrites the file in place, keeping
each day's clubs and "what to bring" as they are. Inside the running container
(the image has no npm):

```bash
# The classes on EduPage, and the groups the configured classes split into
docker compose exec app ./node_modules/.bin/tsx scripts/sync-school-timetable.ts --list
# Show what would be written, then write it (the old file is kept as .bak)
docker compose exec app ./node_modules/.bin/tsx scripts/sync-school-timetable.ts --dry-run
docker compose exec app ./node_modules/.bin/tsx scripts/sync-school-timetable.ts
```

`--school`, `--kiur <class>` and `--kirsi <class>` override the config for one
run. Lessons of every group count (English is English, whichever group). Where
groups have different subjects at the same time, the commoner one is shown;
`--kiur-group "<name>"` or `--kirsi-group "<name>"` narrows it to one group, and
`--kiur-skip <subject>` or `--kirsi-skip <subject>` leaves out a subject the child
does not take; the automatic checks remember both. A subject the app does not
know yet stops it too, naming the subject. On a development machine the same is
`npm run timetable:sync -- …`, with `--file data/school-timetable.json` (the
config is then `data/school.json`).

While the school config exists, the server checks EduPage by itself: every day
from three days before each school holiday ends until the timetable on EduPage
changes (or two weeks into the term, if it doesn't), and once a week the rest
of the time. The holidays are `SCHOOL_HOLIDAYS` in `src/lib/schoolTimetable.ts`;
add the next school year's when they are announced. The app log says
`School timetable sync …` on each check, and a failed check is kept as
`lastError` in `data/school-timetable.sync.json`, next to the remembered groups
and skipped subjects. Set `SCHOOL_TIMETABLE_SYNC=off` to stop the checks.

## Credentials and exact origin

Copy `.env.example` to `.env`. Generate separate family and parent hashes on a
development machine with `npm run auth:hash -- <secret>` (the production image
has no npm) and keep the hashes single-quoted so Compose does not interpolate
their `$` characters. Set a random session secret of at least 32 characters and
the exact public HTTPS origin, without a path or trailing slash:

```dotenv
APP_ORIGIN=https://harjutaja.example.com
CLOUDFLARE_TUNNEL_TOKEN=replace-with-the-tunnel-token
```

Changing `APP_ACCESS_PIN_HASH` signs every device out (see
`docs/authentication-boundary.md`).

Create a Cloudflare Access application for that hostname, and a WAF
rate-limiting rule for `/api/access` and `/api/parent/login`. In the Tunnel
public hostname configuration, route the hostname to the Docker-network origin
`http://pikkuste-harjutaja:3000` — not `127.0.0.1`, `localhost`, or an Unraid
host port. The bundled tunnel service publishes no ports and binds its metrics
listener to container loopback (`127.0.0.1:2000`).

The tunnel (`cloudflared`, compose profile `tunnel`) is started once and then
left alone: an app release never recreates it. That is why every release command
below uses `--no-deps` and names the `app` service.

`init: true` is enabled for both services. Verified startup checks, backs up,
migrates and validates the database before Next.js starts; SIGTERM/SIGINT are
forwarded to Next.js for bounded shutdown. The app container is
`restart: unless-stopped`, so it comes back after an Unraid reboot; a failing
start is retried at most about once a minute and cannot fill the disk (see
"Recovery" below).

The runtime is the digest-pinned `node:22` Alpine image named in the first
`FROM` of the `Dockerfile`, and cloudflared is pinned by tag and digest in
`docker-compose.yml`. Dependabot proposes updates to both weekly
(`.github/dependabot.yml`); a release takes them like any other change. The production
image has **no npm**: run scripts with
`docker compose run --rm --no-deps app ./node_modules/.bin/tsx scripts/<name>.ts`.
The root filesystem is read-only, so ad-hoc code is fed through
`docker exec -i pikkuste-harjutaja node -`.

## Release runbook

Run on the Unraid host. `<sha>` is the reviewed commit; the image tag of the
running release (`docker inspect pikkuste-harjutaja --format '{{.Config.Image}}'`)
is the rollback.

```sh
cd /mnt/user/appdata/mata-teisendamine-vahemaad
```

1. **Before:** take a read-only database snapshot (publication rows, star sums
   per child, attempts, migration count) by feeding a snapshot script through
   `docker exec -i pikkuste-harjutaja node - < snapshot.js`, and note the numbers.
2. **Check out and build** (about 5 minutes; the running app is untouched):
   ```sh
   git fetch -q origin && git checkout -q <sha>
   APP_VERSION=$(date +%Y.%m.%d) APP_IMAGE_TAG=<sha> docker compose build app
   ```
3. **Release:** stop the app, archive the data folder, verify the archive, start
   the new image without touching the tunnel:
   ```sh
   docker compose stop app
   tar -C . -czf backups/data-pre-<sha>.tgz data && tar -tzf backups/data-pre-<sha>.tgz >/dev/null
   APP_VERSION=$(date +%Y.%m.%d) APP_IMAGE_TAG=<sha> docker compose up -d --no-deps --force-recreate app
   ```
4. **Wait for `(healthy)`** in `docker compose ps`. The log shows
   `Database startup verification passed: {...}` with integrity, migration
   count and balances. The health check reads SQLite, takes the write lock and
   checks free space on the data volume.
5. **After:** run the snapshot again. Balances, attempts and publication rows
   must equal the "before" snapshot.
6. **Probes** from outside: the public `/access` page answers 200; a child API
   without a session answers 401; API responses carry `Cache-Control: no-store`.
7. **Record** the SHA, image tag, backup archive and balances.

## Rollback

Stop the new app first. Never run old code against a database a newer release
migrated: restore the matching pre-release archive, then start the old image.

```sh
cd /mnt/user/appdata/mata-teisendamine-vahemaad
docker compose stop app
mv data data.failed-<sha>
tar -C . -xzf backups/data-pre-<sha>.tgz
git checkout -q <old-sha>
APP_IMAGE_TAG=<old-sha> docker compose up -d --no-deps --force-recreate app
```

If the release ran no migration, the old image can start on the current data
without the restore. Keep `data.failed-<sha>` until the cause is understood.

## Recovery

- **The app keeps failing to start:** Docker keeps retrying it, backing off
  to about once a minute. Stop the loop with `docker compose stop app`, then
  read `docker compose logs --tail=300 app`. A corrupt database
  fails the startup integrity check before any copy is made, at most three
  startup backups are written per hour, and logs are capped at 3 x 10 MB.
  Restore the last good copy (nightly
  backup or `backups/data-pre-<sha>.tgz`) with the app stopped, then start it
  with the release command above.
- **After an Unraid reboot** the app comes back by itself
  (`restart: unless-stopped`). A container stopped by hand stays stopped
  until `docker compose up -d --no-deps app`.
- Replace the live SQLite files only with the application stopped, and never
  delete the host data folder.
