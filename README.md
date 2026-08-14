# Podcast Download

Podcast Download records scheduled internet-radio streams, converts them to MP3 when necessary, uploads the episodes to S3-compatible storage, and maintains a podcast RSS feed.

Only explicitly enabled shows are scheduled. The production Ska Parade configuration starts one minute before its listed airtime so the beginning of the program is not clipped.

## Runtime model

The Node process owns its schedules using the `cron` library. No host crontab is required. A recording follows this sequence:

1. Capture the configured stream into `/tmp` for the program duration plus its buffer.
2. Convert non-MP3 sources with FFmpeg.
3. Add ID3 metadata when possible.
4. Upload the episode to S3-compatible storage.
5. Read, update, and publish the show's RSS feed.
6. Remove the temporary audio file.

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
- `bufferSeconds`: extra time recorded before and after the program.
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

The tests use a local in-process audio stream and never contact the production station or storage bucket.

## Docker

After creating the two private configuration files:

```bash
docker compose build
docker compose up -d
docker compose logs -f podcasts
```

The image health check validates the mounted schedule configuration and confirms the scheduler process is alive.

## CI/CD

- GitHub Actions runs tests, dependency auditing, Compose validation, an image build, and a real container smoke test.
- Gitea Actions performs the same checks and deploys pushes to `master` to `ska.rocks`.
- Pull requests and manual workflow runs never deploy.
- The deployment key is repository-scoped and forced to a single deployment command on Ska.
- Deployments are refused while a recording marker exists, preventing an in-progress show from being interrupted.
- Failed container health checks automatically restore the prior image.

See [`deploy/README.md`](deploy/README.md) for the one-time Ska and Gitea setup.
