# SkillBridge runtime architecture

This diagram describes the checked-in multi-process implementation and the local Docker Compose topology. It does not imply that each service is independently deployable in production.

## Local multi-service request and data flow

```mermaid
flowchart LR
    Browser[Browser]
    UI[React and Vite frontend]
    GW[Express API Gateway]
    Auth[Auth service]
    Event[Event service]
    Booking[Booking service]
    Payment[Payment stub]
    Notify[Notification service]
    CV[CV service]
    Match[Matching and roadmap service]
    Assess[Assessment service]
    Analytics[Analytics service]
    GitHub[GitHub OAuth and public API]
    PG[(PostgreSQL server)]
    Mongo[(MongoDB server)]

    Browser -->|load UI| UI
    Browser -->|/api via Vite proxy in local dev| GW
    Browser -->|OAuth consent redirect| GitHub
    GitHub -->|/api/github/oauth/callback| GW
    GW -->|verify external JWT| Auth
    GW --> Auth
    GW --> Event
    GW --> Booking
    GW --> Notify
    GW --> CV
    GW --> Match
    GW --> Assess
    GW --> Analytics
    GW -->|GitHub connect and portfolio| CV
    CV -->|transient OAuth token; public metadata only| GitHub

    Booking --> Event
    Booking --> Payment
    Booking --> Notify
    Booking --> CV
    Match --> Event
    Assess --> Event
    Assess --> Booking
    Analytics --> Event
    Analytics --> Booking
    Analytics --> Notify

    Auth -->|auth_db| PG
    Event -->|event_db| Mongo
    Booking -->|booking_db| Mongo
    Notify -->|notification_db| Mongo
    CV -->|cv_db, including GridFS| Mongo
    Match -->|matching_db| Mongo
    Assess -->|assessment_db| Mongo
```

All inter-service arrows above are synchronous HTTP calls. There is no message broker or durable asynchronous event transport.

## Service and data ownership

| Service | Owns / writes | Reads from other services |
|---|---|---|
| Auth | Users and password hashes in PostgreSQL `auth_db`; issues JWTs | None |
| Event | Internship listings and availability in MongoDB `event_db` | None |
| Booking | Applications in MongoDB `booking_db` | Event, Payment, Notification, CV |
| Payment | In-memory demonstration transaction list only | None |
| Notification | Notification records in MongoDB `notification_db` | None |
| CV | Candidate profile, CV metadata/private GridFS files, GitHub OAuth state and selected public-repository metadata in MongoDB `cv_db` | GitHub OAuth and public repository metadata APIs |
| Matching | Deterministic match results and learning roadmaps in MongoDB `matching_db` | Event |
| Assessment | Assessments, candidate attempts/results and mock-interview practice sessions in MongoDB `assessment_db` | Event and Booking |
| Analytics | No owned datastore | Event, Booking |
| Gateway | No owned datastore | Auth and the routed service for each request |

Compose uses one MongoDB server and one PostgreSQL server. Mongo databases are logically separated, but share server availability and local credentials. The local MongoDB container has no authentication enabled. The unified APIs described below use one Mongo database URI for multiple model collections rather than one database per service.

## Gateway routes

| Gateway route | Handler |
|---|---|
| `/api/auth/*` | Auth |
| `/api/internships/*`, `/api/events/*` | Event |
| `/api/company/internships` | Event (company ownership filter) |
| `/api/bookings/*` | Booking |
| `/api/notifications/*` | Notification |
| `/api/profiles/*` | CV |
| `/api/github/*` | CV (only OAuth callback is public; portfolio management requires candidate JWT) |
| `/api/matches/*`, `/api/roadmaps/*` | Matching |
| `/api/assessments/*`, `/api/mock-interviews/*` | Assessment |
| `/api/metrics` | Analytics |

The browser uses `/api`. In Compose, Vite proxies that prefix to the Gateway container. The Gateway verifies external tokens with Auth and enforces roles on its protected routes.

## Authentication boundaries

- Auth signs JWTs using `JWT_SECRET`; the Gateway asks Auth to verify requests.
- Assessment receives the bearer token and verifies it itself using the same secret.
- GitHub linking uses a short-lived, single-use OAuth state bound to the authenticated candidate. Only public repository metadata is imported; the token is used transiently for GitHub identity lookup and is not persisted.
- Mock interview prompts are curated and its saved feedback is deterministic coaching guidance, not AI-generated or an assessment score.
- Most other services do not authenticate the caller. The Gateway forwards user IDs or role data after checking the external token; internal requests from Booking, Matching, Analytics and Assessment are also plain HTTP without service credentials.
- Consequently, the current trust boundary is the internal network. Not publishing service ports in Compose reduces host exposure, but is not service-to-service authentication. A compromised container or another network participant can call unauthenticated service endpoints.
- The Booking service's `/bookings` read endpoint can return broad application data when no filter is supplied. In Compose it is internal-only; the Gateway's user-facing route supplies the authenticated user ID.

## Timeouts, health and logs

- Gateway outbound requests default to `SERVICE_REQUEST_TIMEOUT_MS` (5000 ms); Gateway `/health` probes each downstream with a 1500 ms timeout.
- Booking, Analytics, Matching and Assessment use the same configurable default for their service calls. There are no automatic HTTP retries.
- MongoDB services use a 3000 ms server-selection timeout; the unified API uses 2000 ms. PostgreSQL uses the `pg` driver's defaults.
- Compose health checks use each service's `/health`. The Gateway health endpoint aggregates downstream checks. Payment and Analytics health indicate process availability; the other service checks also inspect or query their storage.
- Logging is basic stdout/stderr `console` output. There is no centralized logging, distributed tracing, structured request log format, or downstream request-ID propagation.
- Public metrics contain aggregate counts only; notification messages and recipient IDs are excluded.
- CORS allows only exact origins listed in `CORS_ORIGIN` (comma-separated); an unset value does not enable cross-origin browser access. Auth and upload routes still need an edge/WAF rate limit before production.

## Unified deployment paths

### Vercel

```mermaid
flowchart LR
    Browser[Browser]
    Vercel[Vercel static frontend and /api rewrite]
    Unified[api/index.js unified Express handler]
    PG[(PostgreSQL)]
    Mongo[(One MongoDB URI for unified API models)]

    Browser --> Vercel
    Vercel --> Unified
    Unified --> PG
    Unified --> Mongo
```

`vercel.json` sends `/api/*` to `api/index.js`. That file directly implements several service domains in one handler; it is not the Gateway forwarding to separate service deployments. This path is configured in the repository but has not been live-deployed or verified with hosted databases. It shares a Mongo URI, so it does not provide microservice scaling, independent releases, or physical data isolation.

### Render

`render.yaml` starts `node api/index.js` as one unified API web service. It does not start the individual services or the frontend. External MongoDB and PostgreSQL services must be configured; the frontend must be hosted separately and pointed at this API. This configuration has not been live-deployed or verified.

### Local process launchers

`npm start` runs `start-dev.js`, which launches all backend processes and the Vite development server on one workstation. `npm run start:all` launches backend processes with `concurrently`. Neither is a production supervisor or a deployment-independence mechanism; `start:all` also inherits a shared platform `PORT` and can cause port collisions.

## Deployment independence and asynchronous processing

The Compose stack gives each service a separate container/process for local development, but mounts the same repository into each container and installs dependencies at startup. There are no service-specific production Dockerfiles or independent deployment pipelines. The unified Vercel and Render entries deploy one API unit, not the individual microservices.

Booking currently performs HTTP calls synchronously. Its notification is best-effort, and its slot reservation has a compensation path; there is no durable queue, retry policy, or general idempotency key. Payment always returns an in-memory successful zero-amount result. A broker is intentionally not part of this architecture.
