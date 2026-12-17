# Kubernetes (example manifests)

> **Status: written, not applied.** No cluster was available, so these have only been checked as valid YAML. Validate before use: `kubectl apply --dry-run=client -k k8s/`.

What you get: namespace, config, `api` (2 replicas, health probes, non-root, read-only filesystem, no privilege escalation), `worker`, `web`, an Ingress that exposes only the web app, default-deny NetworkPolicies with the few allowed paths, and a one-off migration Job.

What you must provide:
- **Images**: build and push `trainflow-api`, `trainflow-worker`, `trainflow-web` (see `apps/*/Dockerfile`) and replace the `image:` lines. Build `web` with `--build-arg API_ORIGIN=http://api.trainflow.svc.cluster.local:4000`.
- **PostgreSQL and Redis**: use managed services (or your own); they are not in these manifests, and the database needs backups.
- **Secret**: create `trainflow-secrets` with `DATABASE_URL` and `REDIS_URL` (see `secret.example.yaml`). Nothing sensitive is committed.
- **Host and TLS**: set your hostname in `ingress.yaml` and `PUBLIC_WEB_URL` in `configmap.yaml`; add TLS and HSTS at the ingress.

Release order: run the migration Job and wait for it, then roll out `api`, `worker`, `web`.
