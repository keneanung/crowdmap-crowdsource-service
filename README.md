# A service to make crowdsourcing Mudlet maps easier

The current state of the art for a Mudlet crowdmap is to have a repository, to which crowdmap contributors create Pull Requests
in order to submit changes to the crowdmap. However, this proved to be a major hurdle, since git workflows are generally
hard to understand by those that do not work with them daily.

This service simplifies the process by using a base map and a stream of small atomic map change events to build crowdmaps.
The change events are small enough to be recognizable by the service and group changes that are the same together. This
allows for a vetting mechanism: users choose how often a change has been "seen" to include it in their downloaded maps.

Mapping clients submit atomic changes to `POST /change`. They can source the
vetted binary map from `GET /map?format=binary&timesSeen=N` and its version from
`GET /map/version?timesSeen=N`. The API covers room and area creation, deletion,
and metadata updates as well as normal and special-exit mutations.

## Hosting the service

One process can host one or many independent map projects. MongoDB, users,
privacy pages, sponsorship state, and process observability are platform-wide;
baselines, pending changes, review state, health, and map administration are
scoped to a configured `MapProject`. The same image can still be deployed once
per map, but that is no longer required.

### Prepare dependencies

The service uses MongoDB as storage backend. You can run MongoDB locally (recommended for simple self-hosting) or use any
managed MongoDB provider. A free-tier Atlas cluster will work.

#### Change IDs

The service generates time-sortable UUIDv7 values (via the `uuid` library) for each `changeId`. These identifiers:

- Are globally unique without coordination
- Maintain insertion-time ordering (sufficient for change ordering/version derivation)
- Avoid the need for counters, triggers, or extra coordination mechanisms

Only a single collection named `changes` is required; it is created automatically
on first insert. Every document carries a configured `projectId`, and all reads,
writes, deletes, and unique indexes are compound-scoped by that value. Keeping a
single collection makes index migration and coherent backups less error-prone;
the project-bound repository prevents callers from issuing unscoped operations.

#### Project configuration

All runtime configuration lives in `config.yaml`; the former service environment
variables are not supported. Start from the tracked example:

```shell
cp config.example.yaml config.yaml
# The official image runs as node (UID/GID 1000).
chgrp 1000 config.yaml
chmod 640 config.yaml
```

`projects.resolver: single` requires exactly one definition and needs no DNS
mapping. For multiple projects, select the host resolver and map exact hostnames
to project IDs. Every project must have unique baseline paths:

```yaml
projects:
  resolver: host
  platformHost: maps.example.org
  hosts:
    north.maps.example.org: north
    south.maps.example.org: south
  definitions:
    - id: north
      name: Northern Map
      baseline:
        mapFile: /opt/data/north/map
        versionFile: /opt/data/north/version
      upstream:
        mapUrl: https://maps.example.net/north/map
        versionUrl: https://maps.example.net/north/version
    - id: south
      name: Southern Map
      baseline:
        mapFile: /opt/data/south/map
        versionFile: /opt/data/south/version
      upstream:
        mapUrl: https://maps.example.net/south/map
        versionUrl: https://maps.example.net/south/version
```

Only exact lowercase hostnames in `projects.hosts` resolve to projects;
arbitrary `Host` values are rejected. `projects.platformHost` serves the shared
landing, privacy, and funding experience. Project hosts keep the existing relative
`/map` and `/change` API URLs and use the explorer as their landing page.
Express resolves `X-Forwarded-Host` only through `platform.trustProxy`, so set
that value narrowly to the actual reverse-proxy hop count. The optional Traefik
deployment described below is one hop, so use `platform.trustProxy: 1` for it.

Baseline paths must be absolute and are normalized before uniqueness checks.
This keeps writable map data independent from the potentially read-only location
of the YAML file. Compose supplies the file as a Docker secret from the host-side
`config.yaml`. Outside Compose, the service defaults to `config.yaml` in the
working directory; set only the bootstrap variable `CONFIG_FILE` to use another
location.

Do not add a production project called `test`. Run tests as a separate deployment
of the same image with its own Mongo database, volume, host mappings, and secrets.

#### Docker Compose

The provided `compose.yaml` includes a `mongo` service. By default it runs without authentication bound to an internal
Docker network. For production you should enable authentication, restrict network access, or use a managed provider.

Configure the connection under `platform.mongo` in `config.yaml`:

```yaml
platform:
  mongo:
    connectionString: mongodb://mongo:27017
    database: crowdmap
```

If you enable MongoDB authentication, adjust the connection string accordingly, e.g.:
`mongodb://username:password@mongo:27017/?authSource=admin`.

No manual collection creation is necessary.

### Deploy the service

To deploy the service on a Linux machine with the included local MongoDB, place the repository (or just the `compose.yaml`)
on the host and run:

```shell
cp config.example.yaml config.yaml
# Generate a unique bootstrap credential and paste it as platform.initialAdminApiKey:
printf 'cm1_%s.%s\n' "$(uuidgen | tr '[:upper:]' '[:lower:]')" "$(openssl rand -hex 32)"
# Edit every example value and add the generated initial key.
$EDITOR config.yaml
chgrp 1000 config.yaml
chmod 640 config.yaml
docker compose up -d
```

The `platform.privacy` fields are intentionally required. Each deployment is its own
data controller and must publish accurate controller/contact, log-retention,
and processor/transfer information; the source repository never contains a
maintainer's personal address. `platform.privacy.contactUrl` must be an HTTPS contact
page or a `mailto:` URL. If you use a third-country provider, state the country
and transfer safeguard (for example an adequacy decision or SCCs) in
`platform.privacy.processorsAndTransfers`.

The initial key is not written to application logs. It contains a public lookup ID before the `.` and a secret after it, but the complete value is one credential and must be kept secret. Store it in a password manager, use it to create individual administrator accounts, and then remove `platform.initialAdminApiKey` from `config.yaml`. Existing installations that already have an `admin` user do not use this value.

The app will become healthy once both the app and MongoDB healthchecks pass. By
default it is accessible only from the deployment host at
`http://localhost:3000`.

### Publish a release

Release Please maintains a release pull request from Conventional Commit titles.
Merging that pull request updates `package.json`, `package-lock.json`, and
`CHANGELOG.md`, creates the matching Git tag and GitHub Release, and publishes
both `ghcr.io/keneanung/crowdmap-crowdsource-service:vMAJOR.MINOR.PATCH` and
`:latest`. The immutable version tag is the preferred production deployment
reference. If image publication fails after the release is created, run the
**Release Please** workflow manually with the existing release tag to validate
and republish its image. Retrying the newest GitHub Release also restores
`:latest`; retrying an older release does not move `:latest`, preventing a
rollback for deployments that follow that tag.

Every tested push to `main` also publishes a rolling
`ghcr.io/keneanung/crowdmap-crowdsource-service:main` image and an immutable
`main-<full-commit-sha>` image. Use these only for test deployments; they may
contain changes that have not been included in a release.

Repository maintainers must enable GitHub's **Allow auto-merge** setting and
protect `main` with the test, Docker build, and Conventional Commit title checks
required. Enable squash merging so the checked pull-request title becomes the
commit on `main`. Only after those protections are active, create the repository
Actions variable `DEPENDABOT_AUTO_MERGE` with the value `true`. Patch and minor
Dependabot updates are then squash-merged after all required checks pass; major
updates and all GitHub Actions updates still require review.

For Release Please PRs to trigger normal pull-request checks, add a fine-grained
personal access token as the `RELEASE_PLEASE_TOKEN` Actions secret with read and
write access to repository contents, issues, and pull requests. Without that
secret, the workflow falls back to `GITHUB_TOKEN`, but GitHub will not start
additional workflows for the release pull request it creates.

#### Public HTTPS deployment with Traefik

`compose.yaml` has an optional `proxy` profile that starts Traefik and a
one-shot `yq` configuration renderer. It is intended for the host-based project
configuration shown above. The renderer derives Traefik's complete hostname
rule from `projects.platformHost` and `projects.hosts`, so hostnames are defined
only in `config.yaml`.

Before starting the profile:

- Configure every hostname in `projects.platformHost` and `projects.hosts` to
  resolve to this server's public IPv4 and/or IPv6 address.
- Set `platform.trustProxy: 1` in `config.yaml`.
- Ensure TCP ports 80 and 443 can reach the server; Traefik uses port 80 for
  the Let's Encrypt HTTP challenge and redirects normal HTTP traffic to HTTPS.

Then start the deployment with:

```shell
docker compose --profile proxy up -d
```

Traefik obtains and persists Let's Encrypt certificates in the `traefik-acme`
Docker volume. The app is not publicly published; its loopback-only port is
available for server-local diagnostics.

After changing `config.yaml`, recreate both consumers of it. Traefik watches
the rendered configuration and reloads it automatically:

```shell
docker compose --profile proxy up -d --force-recreate app proxy-config
```

Use `docker compose config` (or `docker compose --profile proxy config`) to
inspect the fully resolved Compose configuration before deployment.

Application logs are newline-delimited JSON. Every HTTP response includes an
`X-Request-ID`, and the matching request log entry contains that ID, status, and
duration. Prometheus-compatible metrics are available at `/utility/metrics`,
including bounded HTTP method/status counters and durations; process memory,
high-water RSS, CPU, and event-loop health; map-worker lifecycle and duration;
MongoDB driver connection-pool activity; and project availability. Request paths
are deliberately not used as metric labels.

If you prefer using an external/managed MongoDB instance, remove or comment out the `mongo` service in the compose file and
update `platform.mongo.connectionString` and `platform.mongo.database` in the
YAML file.

### Optional Ko-fi sponsorships

Add `platform.sponsorship` to `config.yaml` to show Ko-fi support on
`/contribute.html`:

```yaml
platform:
  sponsorship:
    profileUrl: https://ko-fi.com/example
    monthlyGoal: 20
    currency: EUR
    currencyDecimalPlaces: 2
    webhookToken: replace-with-the-ko-fi-verification-token
```

`currencyDecimalPlaces` is the number of minor-unit
digits for the configured currency (default `2` for USD/EUR; set `0` for JPY).
The profile URL must
be an HTTPS `ko-fi.com` URL; the goal is a positive number in the configured
three-letter currency. When no profile is configured, the contribution page
remains available for code, stars, and author sponsorship, and `/sponsor.html`
redirects to it. Only the Ko-fi support card and sponsorship API are unavailable.

In Ko-fi, configure a webhook to `https://your-service.example/sponsorship/webhook/kofi`
and use the same verification token as `platform.sponsorship.webhookToken`. The
service accepts Donation and Subscription notifications in the configured currency. It stores
only the amount, currency, received time, remaining sponsorship credit, and a
hash of the payment identifier—never the notification's raw payload or donor
fields. Unused credit carries into later calendar months; at each reset, one
monthly goal is consumed from the outstanding credit. Fully used payment records
are deleted, while the hashed identifier is retained for 30 days to prevent
delayed duplicate webhooks. The current outstanding credit is displayed against
the goal.
The endpoint returns the HTTP `200` response Ko-fi requires before it stops
retrying a notification.

#### Sponsorship tracking limits

Sponsorship progress is an informational, best-effort estimate of operating
cost coverage; it is not a payment ledger or accounting system. The included
standalone MongoDB deployment does not provide multi-document transactions.
Run one application replica when sponsorships are enabled. After an unexpected
process or database failure during a month transition, a delayed duplicate
notification or cleanup can temporarily leave the displayed credit inaccurate
until it is reviewed. Do not use this feature to make financial commitments,
allocate donor benefits, or determine access to a service.

### Review map changes

Open `/review.html` to inspect pending reports. The review workspace can search
and filter changes, highlights changes that touch or depend on the same map
target, and previews one or more selected changes against the current baseline.
Reports are grouped by baseline area, then room, with oldest reports first
within each group. Area and room groups can be collapsed; their expanded state
is preserved while filtering, selecting, or refreshing reports. Area-wide and map-wide reports have their own groups. Room
moves stay with their baseline area so changing the preview selection does not
move reports around. Missing targets are marked as absent from the baseline;
during upstream review, published names and former areas are retained when
available. Rooms without a known area stay together under “Rooms with unknown
area”. An absent room's proposed area is used only when its area reports agree.
Each related-change hint identifies the other report and explains the shared
target or dependency. These relationships are review hints rather than
automatic conflict decisions.

One way to prepare an upstream update is to select reports to propose, preview
them, and use **Download selected map**. The download is a binary Mudlet map
with exactly those reports applied to the current baseline. An upstream map may
also be changed through its normal workflow. After any new upstream map and
version are published, return to the review workspace to stage and apply the
new baseline.

After publishing a new upstream map/version pair, mark only reports already
represented by that pair and apply the baseline update with a `map_admin` API
key assigned to that project. Project assignments are stored in
`mapAdminProjects`; `site_admin` remains platform-wide and may administer every
project. A legacy `map_admin` is migrated to the sole configured project during
a single-project startup. The key remains in page memory and is not stored in browser storage. The
server verifies the displayed baseline version, validates the downloaded pair,
and compares every pending report with the old and downloaded maps before
replacing the baseline. Reports already satisfied by the downloaded map are
removed automatically. Reports whose target changed upstream to a different
value remain pending and are flagged for the current review with the upstream
baseline version and a reason. A baseline update can also be applied with nothing marked when the
upstream update is unrelated to pending reports.

### Back up and restore

The YAML configuration, MongoDB data, and every configured project baseline
`map`/`version` pair form one recovery unit.
Restoring only one side can reapply changes that were already incorporated into
the baseline. The included Compose setup persists them in the `mongo-data` and
`map-data` volumes.

For a small Compose deployment, stop the app while taking a consistent backup:

```shell
backup_dir="backup-$(date -u +%Y%m%dT%H%M%SZ)"
database_name="crowdmap" # Must exactly match platform.mongo.database in config.yaml.
mkdir -p "$backup_dir"
docker compose stop app
docker compose exec -T mongo mongodump --db "$database_name" --archive --gzip > "$backup_dir/mongo.archive.gz"
docker compose cp app:/opt/data "$backup_dir/data"
cp config.yaml "$backup_dir/config.yaml"
chmod 600 "$backup_dir/config.yaml"
docker compose start app
```

Verify that the Mongo archive and every configured baseline pair exist and retain them according to your recovery
policy. Automate this process and test restores regularly. Managed MongoDB users
should use a provider snapshot while the app is stopped, and archive the complete
baseline data directory from the same maintenance window.

To restore into an existing Compose deployment, first back up its current state.
Then stop the app and restore the complete recovery set before starting it again:

```shell
backup_dir="backup-YYYYMMDDTHHMMSSZ"
database_name="crowdmap" # Must exactly match the backed-up platform.mongo.database.
docker compose stop app
cp "$backup_dir/config.yaml" config.yaml
chgrp 1000 config.yaml
chmod 640 config.yaml
docker compose exec -T mongo mongorestore --drop --archive --gzip --nsInclude "$database_name.*" < "$backup_dir/mongo.archive.gz"
docker compose cp "$backup_dir/data/." app:/opt/data
docker compose run --rm --no-deps --user root app chown -R node:node /opt/data
docker compose start app
docker compose exec -T mongo mongosh "$database_name" --quiet --eval 'db.runCommand({ ping: 1 }).ok'
curl --fail http://localhost:3000/utility/healthcheck
```

Do not start the app after a partial restore. If any restore command fails, leave
it stopped, correct the failure, and restore the complete recovery unit again.

#### Safe migration from older releases

At startup, legacy `changes` without `projectId` and legacy `map_admin` users
without project assignments are migrated only when exactly one project is
configured. If more than one project makes assignment ambiguous, startup fails
with instructions to run the image once in single-project mode, verify the
assignment, and only then enable multi-project configuration. No legacy records
are deleted. Old global unique indexes are replaced after document migration
with project-compound indexes.

The container health check covers required platform dependencies such as MongoDB.
`GET /utility/status` additionally reports every configured project as `ok` or
`unavailable` from the last startup or retry check; one broken baseline does not
make healthy project hosts unavailable. Unavailable projects are validated again
every 60 seconds, while detailed validation errors remain in the service logs.

### Map output caching

Map downloads and renderer requests reuse generated output when the project,
baseline generation, format, and ordered change IDs match. Different `reporter`,
`timesSeen`, `include`, or `exclude` parameters can share an output when they
select the same ordered changes. Selection is queried on every request, so
current support and observation ordering still determine the result. Concurrent
equivalent requests share one generation. Failed generation is never cached.
Staged upstream review downloads bypass the cache.

The process-local memory cache defaults to 64 MiB of retained output bytes and
32 entries across all projects, with least-recently-used eviction. Configure
`platform.mapCache.maxBytes` and `platform.mapCache.maxEntries` to change these
limits; setting either to zero disables caching. Oversized outputs are shared
while generation is in flight but are not retained. These limits exclude active
workers, in-flight outputs, and response buffers. Each process starts with an
empty cache. Download files remain request-owned and are removed after streaming.

Baseline mutations use a new generation identity even if the upstream version
string is unchanged. Requests overlapping a mutation retry before returning a
result. Obsolete cached entries remain bounded and are evicted as new outputs
arrive. Prometheus metrics expose cache events (`hit`, `miss`, `coalesced`,
`eviction`), retained bytes, and entry count under `crowdmap_map_cache_*`.

### Service map changelogs

`GET /map/changelog?timesSeen=N&expectedVersion=VERSION` describes the net
changes from the current base map to the selected service map. It accepts the
same `reporter`, `include`, and `exclude` selection parameters as map downloads.
Obtain `expectedVersion` from `/map/version` with the same selection parameters,
fetch the changelog, then download
`/map?format=binary&timesSeen=N&expectedVersion=VERSION` using the same selection.
A stale version returns HTTP 409; restart the version check in that case.
Existing map clients can omit `expectedVersion`. Staged upstream review maps do
not support changelogs or expected-version validation.

The response is UTF-8 plain text (`text/plain`), with natural paragraphs rather
than JSON or a structured list of entries. Add `format=lua` for Lua 5.1 source
defining the mapper-compatible `changelog` array. The first sentence becomes a
short title in the final item for the mapper’s “Latest changes” line. The
remaining prose forms the body, with each nonempty line in its own array
entry, so the full-changelog view does not repeat the title or the whole
paragraph.
A title-only note appears once.
That final item is limited to 600 Unicode code points; if the opening sentence
exceeds that limit, its full text is also retained as a separate item. Lua color tags are
neutralized. Both formats share the same cached generation. `X-Changelog-Source` is `ai`,
`deterministic`, or `empty`. Version metadata is carried in `X-Map-Version` and
`X-Map-Version-Raw`. Selection-dependent map and changelog responses use
`Cache-Control: private, no-store`. Versions are fingerprints of the selected
changes and baseline version string; replacing baseline contents under the same
version does not create a distinct public version. Internally, baseline
generation still invalidates cached notes.

Notes compare final map state, so overwrites and operations that cancel out do
not appear as separate changes. The model receives complete typed changes grouped by area, with explicit count
units. Every changed route and room rename is included, not just examples.
Special exits are grouped by exact command and operation, with every source and
before/after destination; normal exits have explicit directions. Metadata totals
separate properties, distinct affected rooms, existing rooms, and initialization
on newly added rooms. Raw metadata values and hashes remain excluded.
Added rooms and deleted rooms are listed explicitly. Exit drawing changes retain
the affected room, exit key, and property, without sending full drawing geometry.
Room moves include source/destination areas. Set optional
`projects.definitions[].game` to supply the game name as model context. Command
importance is left to the model; there are no game-specific priority rules.
If the complete overview exceeds the input byte limit, the service uses
complete deterministic notes instead of silently sampling or dropping changes.
An empty difference returns “No changes from the base map” without an AI call.
Names are treated as untrusted data. Reporter identities, user-data values, and
raw hashes are excluded from the AI overview. Metadata and hash mutations are
summarized as counts. Generated prose is checked for nonempty text, size, and control characters, but is not proof that
reported map changes or generated descriptions are correct. Prose validation does
not establish factual accuracy or complete coverage; clients must display it as
text, not markup.

To enable AI notes, add credentials to the secret-mounted deployment YAML:

```yaml
platform:
  changelog:
    openrouter:
      apiKey: "<deployment secret>"
      model: openrouter/free
      timeoutMs: 60000
```

Alternatively, configure any OpenAI-compatible Chat Completions endpoint:

```yaml
platform:
  changelog:
    inputFormat: editorial # structured (default) | editorial
    api:
      baseUrl: http://changelog-model:8080/v1
      model: qwen4q3 # Must match the model alias on your server.
      timeoutMs: 90000
      generationTimeoutMs: 300000
      maxTokens: 768
      # apiKey: "<deployment secret>" # Optional for authenticated endpoints.
```

The generic `api` section requires an explicit, nonblank `baseUrl`.
The service appends `/chat/completions` to `baseUrl`. Use the address reachable
from the service container; `localhost` means that container itself. Configuring
`api` enables generation even without a key; omit both API sections for
deterministic notes. To use OpenRouter with the same configuration, set
`baseUrl: https://openrouter.ai/api/v1` and supply its key and model. Use either
`api` or the legacy `openrouter` section, never both. The legacy section retains
its key-based enablement and defaults. Both sections accept `baseUrl`, `apiKey`,
`model`, `maxTokens` (default 4096), and the deadline and reasoning settings below.

- `timeoutMs` is how long the service waits for AI notes before returning
  deterministic notes. It defaults to 60 seconds and starts with the provider
  request, after the map diff is prepared.
- `generationTimeoutMs` bounds the complete provider request, including reading
  the response body. It defaults to five minutes or `timeoutMs`, whichever is
  greater. With caching enabled, generation can continue after the deterministic
  response. If it succeeds, subsequent requests for the same map version and
  selection can use the validated notes from the cache.

Both deadlines are integer milliseconds from 1 to 2147483647, and
`generationTimeoutMs` must be at least `timeoutMs`. Equal deadlines stop
generation at the response deadline. With the generated-output cache disabled,
`timeoutMs` also bounds the provider request.

The optional `reasoningEnabled` setting sends OpenRouter's
`reasoning.enabled` extension. Omit it for servers
that do not support it. Configure reasoning off in the local model server when
using the benchmarked Qwen setup. This change does not deploy a model server.

`inputFormat` is independent of the endpoint. `structured` preserves the complete
existing overview. `editorial` groups navigation counts, source directions,
commands, rename pairs, moves and area changes, and replaces housekeeping detail
with “Housekeeping updates were also applied.” Other minor scalar, metadata,
label, lock and drawing updates are also summarized as housekeeping. It omits
IDs and endpoint room details. Each format has its own default prompt; editorial
has no fixed word ceiling. Public deterministic notes and fallback retain the
complete facts. Input format, endpoint, token limit, timeout, reasoning and prompt
settings participate in caching. Restart after configuration changes.

The exact current prompt and customization instructions are documented in
[Changelog generation prompt](docs/changelog-prompt.md). Optional
`platform.changelog.prompt` replaces the default editorial instructions; omit
it or leave it blank to keep the built-in prompt. Map data is supplied separately.
Restart after changing the setting. The prompt is included in the notes cache key.

A nonblank key enables AI automatically. The model defaults to `openrouter/free`;
an administrator can choose any compatible OpenRouter model, including paid
models. No JSON-schema or JSON-output support is required. Spending limits and provider policies
belong in OpenRouter; there is no service budget setting or automatic paid-model
fallback. Update `platform.privacy.processorsAndTransfers` to describe OpenRouter
and the providers allowed by your account policies, including the map names and
change examples sent for processing. See the
[OpenRouter privacy deployment guide](docs/openrouter-privacy.md) for the data
sent, account settings to check, and suggested disclosure wording. Never commit
the deployment key.

The service produces deterministic prose when AI is disabled or when provider
errors, refusal, truncation, or invalid output occur. Disabling optional
reasoning can reduce latency and leave more tokens for the changelog.
Models with mandatory reasoning may reject an explicit disabled setting. There are no automatic
retries, a 48,000-byte overview limit, and bounded output. Oversized overviews use
complete deterministic notes instead of dropping areas. Map downloads do not
invoke or wait for AI. Changelog requests generate notes on demand.

Changelogs share the existing process-local map cache's byte and entry limits,
in a separate key namespace. Equivalent ordered selections share one concurrent
request and reuse notes across reporters, thresholds, and map formats. Keys
include project, baseline generation, endpoint, input format, generation settings, prompt version,
language (English initially), and AI/deterministic mode. Provider-failure
fallbacks expire after 60 seconds to allow recovery. Oversized-input deterministic
notes remain cached until eviction because retrying cannot enable AI for that input. Successful notes remain
until eviction. Restart, eviction, another instance, or disabled caching can
cause another provider request. No historical snapshots or persistent AI store
are required. Generation logs record outcome, duration, model, and token usage
when available, plus sanitized failure categories and HTTP status on fallback,
without credentials, provider error bodies, reporter identities, or prompt content.

## Contributing

For code setup and contribution guidelines, see [the Contribution file](CONTRIBUTING.md).

### Current observations and report replacement

A reporter now supports their latest received value for each map property,
including coordinates, names, room membership, routes, locks, weights, doors,
user-data keys, and labels. Opposing operations such as setting/deleting a key
or locking/unlocking an exit replace support for the same property. Other
reporters' observations remain independent. Room and area creation/deletion
remain separate operations under the existing map-application rules; there is
no automatic conflict quarantine or dependency cleanup.

The existing `POST /change` payload is unchanged. Arrival order is treated as
intent: a late retry can replace a more recent opinion. Eligible reports are
applied in the order of their newest remaining observation, with deterministic
tie-breaking. Each logical report retains its change ID while observations
still support it.
After its last observation is removed or replaced, the report is deleted; a
later submission of that value receives a new change ID and timestamp. Map
versions combine the baseline version with a SHA-256 hash of the complete ordered list
of included change IDs; vote-count changes alone do not change that version.

The `changes` collection stores report definitions. The new `observations`
collection stores current support, with a unique project/reporter/property key.
Support replacement is a single atomic MongoDB write, including its database
timestamp; reads aggregate support counts from observations. Mutations and
orphan cleanup share a renewable MongoDB lease per project, coordinating
concurrent requests and application instances. Each acquisition advances a
persistent write fence; definitions and observations record that fence so
stale writes or deletes cannot overwrite work accepted under a newer lease.
Writers stop issuing further operations once they detect lease loss. No replica set, transaction
coordinator, event log, or background projector is required.

On first startup, legacy support is copied into observation records before its
old reporter arrays are cleared. Conflicting historical votes are preserved
because their original observation order is unknown; the reporter's next
submission for that property replaces those legacy votes. The migration is
resumable. Back up MongoDB before upgrading, stop older application instances,
and complete the initial migration with one instance before scaling out.
Downgrading requires restoring that backup because the old application reads
the retired reporter arrays. Startup repairs existing unreferenced definitions
and dangling observations after migration, including records left by
interrupted writes. After support replacement, withdrawal, deletion, and
baseline reconciliation, cleanup visits only the affected change IDs. Full-
project repair runs only at startup. Cleanup preserves changes with remaining
support and retains empty observation identities as fence tombstones. They
contain no reports and contribute no support, but prevent expired writers from
recreating withdrawn observations. A later valid submission reuses the
identity with a newer fence. Deleted logical change identities also retain a
fence tombstone, excluded from review and map output. Reactivating one assigns
a fresh change ID; a delayed old definition upsert cannot undo its retirement.
Existing tombstones are not rewritten by unrelated mutations.

A change is a distinct proposed map operation, identified by its target and
complete payload. An observation is a reporter's current support for that
operation. Review operates on changes and their effects on the map. The review
page shows support counts to inform the administrator's decision; individual observations
are an internal storage detail. `POST /change/delete` accepts `changeIds` and
deletes each selected change, then cleans up its observations. Baseline
reconciliation similarly deletes changes already satisfied or explicitly discarded
by the administrator. Independent changes remain pending.

Database regressions run against standalone MongoDB when
`OBSERVATION_TEST_MONGO_URL` is set, for example:

```sh
OBSERVATION_TEST_MONGO_URL=mongodb://127.0.0.1:27017 npm test
```

CI runs these checks alongside the regular suite. The database tests create and
remove a dedicated test database, rather than using production data.
