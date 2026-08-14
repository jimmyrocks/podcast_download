# Ska deployment

The production worker lives at `/opt/stack/apps/podcasts`. Its private files are:

- `/opt/stack/apps/podcasts/podcasts.env`
- `/opt/stack/apps/podcasts/podcasts/download-stream/streamConfigs.json`

Both files must be regular files owned by the deployment user with mode `600`. They are never included in an image or Git repository.

Install the deployment assets once:

```bash
install -m 755 deploy/gitea-deploy-podcast-download /opt/stack/bin/gitea-deploy-podcast-download
install -m 644 docker-compose.yml /opt/stack/apps/podcasts/docker-compose.yml
```

Create a dedicated Ed25519 key. Add its public half to Ska's `~/.ssh/authorized_keys` with this forced command:

```text
restrict,command="/opt/stack/bin/gitea-deploy-podcast-download" ssh-ed25519 PUBLIC_KEY gitea-podcast-download-deploy
```

Store the private half as the `DEPLOY_SSH_KEY` Actions secret in `personal/podcast_download`. Only a push to `master` deploys; pull requests and manual workflow runs only verify/build.

The deploy script refuses to replace the container while `/tmp/podcast-download.recording` exists, validates the image revision label, waits for Docker health, and automatically rolls back a failed deployment.
