# TrainFlow documentation

| Read this | For |
|---|---|
| [requirements/business-requirements.md](requirements/business-requirements.md) | What the platform must do and why |
| [architecture/overview.md](architecture/overview.md) | How it is built (apps, modules, request path) |
| [architecture/solution-proposals.md](architecture/solution-proposals.md) | The options considered before building |
| [decisions/](decisions) | Eleven ADRs: database, queue, auth, reference numbers, approvals, finance, users and notifications, AI extraction, outbox and worker, rate limits and headers, assistant |
| [database/erd.md](database/erd.md) | Generated ERD (`pnpm erd`) |
| [database/design-notes.md](database/design-notes.md) | Why the schema looks the way it does |
| [api/openapi.json](api/openapi.json) | Generated API document (also in the app: account menu, API reference) |
| [security.md](security.md) | What protects the system, and the known gaps |
| [operations.md](operations.md) | Running, configuring, backing up and troubleshooting |
| [../k8s/README.md](../k8s/README.md) | Example Kubernetes manifests (written, not applied) |
| [implementation-progress.md](implementation-progress.md) | What is built, with the test evidence, and what is not |

Generated files (`erd.md`, `openapi.json`) are produced from the code and must not be edited by hand.
