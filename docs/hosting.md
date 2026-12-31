# Free Public Hosting

[`render.yaml`](../render.yaml) runs both services on [Render](https://render.com) and keeps the data in [Supabase](https://supabase.com). Both have free plans.

## Set it up

1. **Supabase:** create a project in the Singapore region and save its database password.
2. In the project, select **Connect > Session pooler**. Note the host (`aws-…pooler.supabase.com`) and the user (`postgres.…`). The direct connection does not work from Render, which has no IPv6.
3. **Render:** select **New > Blueprint** and choose this repository.
4. Enter the host, user and password from Supabase as `POSTGRES_HOST`, `POSTGRES_USER` and `POSTGRES_PASSWORD`, then select **Deploy Blueprint**.
5. Wait until both services are live. The first build takes several minutes. The scoring service creates the tables.
6. Open `/health` on `fitpulse-api`. It should answer `"status": "ok"`.

Render creates the signing and admin keys itself. If the names are taken, it adds letters to the addresses, so copy the addresses from the dashboard.

Put these two addresses in [`android-apk.yml`](../.github/workflows/android-apk.yml), in both the `default` lines and `env`, then [build the Android app](../mobile/README.md#install-it). For alerts, add the Firebase key to `fitpulse-scoring` as a secret file, and set `FIREBASE_CREDENTIALS_FILE` to its path, `/etc/secrets/<file name>`.

## What is different from the local version

- **No Kafka.** With `EVENT_QUEUE=postgres`, the outbox worker adds events to the table `queue.events`. The scoring service reads them one at a time, in order. It handles and removes each event in one transaction, so none is lost or counted twice. The retry limits and dead letters are the same as with Kafka.
- **Services sleep after 15 minutes without requests.** The Android app wakes both when it opens and after it sends a workout. Until then, events wait in the queue and streak warnings are not sent.
- **Starting takes time.** At Render's free size (0.1 CPU, 512 MB), the scoring service started in about a minute on a test machine and used about 220 MB.

## Limits of the free plans

- Render shares 750 running hours a month between both services, and stops them for the rest of the month when they run out.
- Supabase allows 500 MB of data, and pauses a project after a week without use. Resume it in the dashboard.

## Check a change first

This runs the hosted version on your computer, with Render's limits:

```bash
docker compose -f infra/render/docker-compose.yml up -d --build --wait
bash .github/scripts/smoke-test.sh
```
