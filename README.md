# Podcast Download

Podcast Download records scheduled internet-radio streams, converts them to MP3 when necessary, uploads the episodes to S3-compatible storage, and maintains a podcast RSS feed.

Only explicitly enabled shows are scheduled. The production Ska Parade configuration starts one minute before its listed airtime so the beginning of the program is not clipped.

## Runtime model

The Node process owns its schedules using the `cron` library. No host crontab is required. A recording follows this sequence:

1. Capture into `/tmp` until a wall-clock deadline, reconnecting when the HTTP stream ends early.
2. Fail if the station remains unavailable beyond the configured reconnect window.
3. Normalize the capture to MP3, trimming its guard buffers to the configured show length, and add ID3 metadata.
4. Probe the finished file with ffprobe and reject recordings shorter than the configured minimum.
5. Read the current feed and upload the validated episode with an exact post-ID3 byte length.
6. Back up, rebuild, and atomically replace the RSS object.
7. Remove the temporary audio file.

An early HTTP EOF is never treated as a completed show. Invalid or truncated audio is not uploaded and cannot enter the feed.

Shows may also define a conditional encore retry. At that schedule, the worker checks both the canonical episode object and its RSS entry. It skips the encore when the primary is complete; otherwise it records the encore and publishes it into the original primary episode slot, avoiding a duplicate episode.

The container runs as a non-root user with a read-only filesystem, dropped Linux capabilities, and a size-limited `/tmp` filesystem.

## Configuration

Copy the examples and edit the private copies:

```bash
cp podcasts.env.example podcasts.env
cp podcasts/download-stream/streamConfigs.json.example \
  podcasts/download-stream/streamConfigs.json
chmod 600 podcasts.env podcasts/download-stream/streamConfigs.json
```

`podcasts.env` contains the storage credentials:

```dotenv
SPACES_ACCESS=XXX
SPACES_KEY=XXX
SPACES_BUCKET=XXX
SPACES_ENDPOINT=nyc3.digitaloceanspaces.com
SPACES_REGION=us-east-1
```

`streamConfigs.json` is a JSON object keyed by show name. Each show supports:

- `enabled`: only the boolean value `true` creates a schedule.
- `stream`: source audio URL.
- `startTime`: local 24-hour time such as `20:00`.
- `dayOfWeek`: day name such as `Sun`.
- `timezone`: IANA timezone such as `America/Los_Angeles`.
- `length`: program length in minutes.
- `bufferSeconds`: guard time captured before and after the program, then trimmed from the published episode.
- `retrySchedule`: optional `dayOfWeek`, `startTime`, and verification `bufferSeconds` for a repeat airing used only when the primary episode is missing, corrupt, or truncated.
- `streamFormat`: `mp3` (the backward-compatible default) or `aac`.
- `maxReconnectGapSeconds`: maximum continuous station outage during capture; defaults to `120`.
- `minimumDurationRatio`: minimum accepted audio duration compared with the scheduled show; defaults to `0.98`.
- `podcastCategory`: an Apple Podcasts category such as `Music`.
- Podcast metadata including title, host, link, description, image, and genre.

The active environment and stream configuration are ignored by Git and mounted read-only at runtime. Generated RSS/audio files and `node_modules` are also ignored.

## Development

Node.js 24 or newer is required.

```bash
cd podcasts/download-stream
npm ci
npm run check
npm test
npm audit --omit=dev --audit-level=moderate
```

The tests use mocked streams and storage and never contact the production station or bucket.

## Feed audit and repair

The feed repair command is a dry run by default. It checks every enclosure with storage HEAD requests, probes size outliers with ffprobe, corrects legacy dates and byte lengths in memory, and reports missing, corrupt, duplicate, or truncated episodes:

```bash
npm run audit:feed
```

Applying a repair requires valid 1400–3000 pixel square artwork and an explicit acknowledgement before feed entries can be removed:

```bash
npm run repair:feed -- --archive-minimum-ratio=0.50 --remove-broken-episodes
```

The audit defaults to the show's `minimumDurationRatio`. An apply that would remove feed entries requires both an explicit `--archive-minimum-ratio` and `--remove-broken-episodes`, preventing an accidental cleanup at an unreviewed threshold. Before an apply, the original feed is saved to a timestamped private storage key. Media files are never deleted.

## Docker

After creating the two private configuration files:

```bash
docker compose build
docker compose up -d
docker compose logs -f podcasts
```

The image health check validates the mounted schedule configuration and confirms the scheduler process is alive. CI also performs an actual AAC-to-MP3 conversion and ffprobe validation inside the built image.

## CI/CD

- GitHub Actions runs tests, dependency auditing, Compose validation, an image build, and a real container smoke test.
- Gitea Actions performs the same checks and deploys pushes to `master` to `ska.rocks`.
- Pull requests and manual workflow runs never deploy.
- The deployment key is repository-scoped and forced to a single deployment command on Ska.
- Deployments are refused while a recording marker exists, preventing an in-progress show from being interrupted.
- Failed container health checks automatically restore the prior image.

See [`deploy/README.md`](deploy/README.md) for the one-time Ska and Gitea setup.
