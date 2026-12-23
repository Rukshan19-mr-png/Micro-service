# SkillBridge

SkillBridge is a React/Vite application backed by Express services. The repository has a service-oriented local runtime, but it does not yet provide independently buildable production service images or authenticated service-to-service calls across all boundaries. This document describes the code and deployment options as they exist today.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the service/data-ownership diagram, Gateway routes, authentication boundaries, health checks, and deployment limitations.

### Service responsibilities and persistence

| Service | Responsibility | Current persistence / behavior |
|---|---|---|
| API Gateway | Frontend API entry, JWT verification through Auth, route forwarding | Stateless |
| Auth | Register/login, issue and verify JWTs | PostgreSQL `auth_db` |
| Event | Internship listings and availability | MongoDB `event_db` |
| Booking | Applications and slot/payment/notification workflow | MongoDB `booking_db` |
| Payment | Payment endpoint used by Booking | In-memory demonstration stub; always returns a successful zero-amount result |
| Notification | Store and list notifications | MongoDB `notification_db`; invoked synchronously over HTTP |
| CV | Candidate profile, private GridFS CV files, and candidate-owned GitHub public-repository metadata | MongoDB `cv_db` |
| Matching | Deterministic matches and learning roadmaps | MongoDB `matching_db` |
| Assessment | Company assessments, invitations, attempts and scores; candidate mock-interview practice sessions | MongoDB `assessment_db` |
| Analytics | Aggregate metrics from other services | No local persistence |

Compose runs one MongoDB server and one PostgreSQL server, with separate logical Mongo databases per service and a PostgreSQL database for Auth. This is logical ownership, not independent database infrastructure or credentials. The Vercel/Render unified API instead uses one `MONGO_URI` for its model collections.

## Local multi-service development

Requirements for the local Compose stack: Docker Engine and Docker Compose v2. The service containers currently use Node.js 20; Vercel production builds use Node.js 26.

From the repository root:

```powershell
docker compose --project-directory . -f infrastructure/docker-compose.yml up
```

Open:

- Frontend: `http://localhost:5173`
- API Gateway: `http://localhost:8000`
- Gateway health: `http://localhost:8000/health`

The frontend and Gateway are available on localhost. Database ports are also bound to loopback for local tools; backend service ports are not published and remain on the Compose network. Use the Gateway rather than calling backend services directly.

The Compose file is a local-development setup: it bind-mounts the repository and runs `npm install` when service containers start. It is not a production image/build pipeline. Its default JWT and PostgreSQL credentials are development-only; override them for any shared environment. MongoDB has no authentication configured in this local stack.

Stop the stack with:

```powershell
docker compose --project-directory . -f infrastructure/docker-compose.yml down
```

Data remains in named volumes. `down -v` deletes the local database volumes.

### Local processes without Compose

`npm start` starts the local process runner in `start-dev.js`, including the Vite development server. It requires local PostgreSQL and MongoDB and exposes the service ports on the development host; use it only on a trusted workstation. Install both dependency sets first:

```powershell
npm install
npm install --prefix frontend
npm start
```

The runner assigns distinct local ports and per-service Mongo database URIs. `npm run start:all` starts backend processes with `concurrently`; it does not start databases or the frontend and is for local use only. Do not use it as a production deployment command: platform-injected `PORT` values are inherited by the child services and can collide.

The local process runner now uses service-specific Mongo databases. Existing development records previously stored in a shared `event_db` by that runner are not migrated automatically.

## API Gateway and authentication

The frontend uses same-origin `/api` requests. Vite proxies these requests to the Gateway during local development; Compose configures the same proxy to reach `api-gateway:8000`.

The Gateway verifies incoming bearer tokens by calling Auth (`GET /auth/verify`) and enforces roles on protected routes. The assessment service also verifies the forwarded JWT using the shared `JWT_SECRET`. Most other downstream services do **not** authenticate service callers: the Gateway forwards identity as IDs/body fields, and internal HTTP calls rely on network reachability. Compose does not publish those service ports, but this is network isolation, not service-to-service authentication. Do not expose the backend service network directly to untrusted clients.

The public metrics route returns aggregate counts only; notification messages and recipient IDs are not part of its response. Auth and upload endpoints do not currently have application-level rate limiting. Add an edge/WAF rate limit before production, and do not treat CORS as an authentication control.

The Gateway routes:

| Route family | Downstream |
|---|---|
| `/api/auth/*` | Auth |
| `/api/internships/*`, `/api/events/*` | Event |
| `/api/company/internships` | Event (company ownership filter) |
| `/api/bookings/*` | Booking |
| `/api/notifications/*` | Notification |
| `/api/profiles/*` | CV |
| `/api/github/*` | CV (OAuth callback is public; portfolio management requires candidate JWT) |
| `/api/matches/*`, `/api/roadmaps/*` | Matching |
| `/api/assessments/*`, `/api/mock-interviews/*` | Assessment |
| `/api/metrics` | Analytics |

`/health` aggregates service health responses and returns degraded status if any downstream check fails. The Gateway uses a configurable default outbound timeout of 5 seconds; its health probes use 1.5 seconds. Booking, Analytics, Matching, and Assessment use the same configurable 5-second service-request timeout. These are HTTP request timeouts, not retries.

## Asynchronous workflows, logging and health

There is no RabbitMQ, Redis queue, or other message broker in the working system. Booking calls Event, Payment, and Notification over synchronous HTTP. Notification failure is logged and does not undo a saved application; slot reservation has a compensating release on the Booking-service failure path. This is not a durable queue workflow and does not provide general retry/idempotency guarantees. Payment is simulated and in-memory.

Services log to stdout/stderr with basic `console` messages. Docker exposes these through `docker compose logs`; there is no centralized log aggregation, structured request tracing, or cross-service request-ID propagation. The Gateway creates a request ID for its own response, but it is not propagated to downstream calls.

Compose waits on database and service health checks before starting dependents. Auth, Event, Booking, Notification, CV, Matching and Assessment health checks include their storage readiness; Payment and Analytics health endpoints indicate process availability only. The Gateway health check aggregates downstream health. These checks are startup/availability signals, not a full monitoring or recovery system.

## Environment variables

Compose supplies service URLs and database names internally. For local overrides, Compose reads variables from the shell or a root `.env` file.

| Variable | Used by | Purpose |
|---|---|---|
| `JWT_SECRET` | Auth, Assessment; unified API | Shared signing/verification secret. Use a strong private value outside local development. |
| `JWT_EXPIRES_IN` | Auth, unified API | Token lifetime; defaults to `2h`. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Compose PostgreSQL and Auth | Local PostgreSQL credentials/database. |
| `DATABASE_URL` | Unified API | Optional PostgreSQL connection URL; takes precedence over the separate `DB_*` settings. Use a pooled, TLS-enabled URL for serverless hosting. |
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_PORT` | Auth and unified API | PostgreSQL connection when `DATABASE_URL` is unset. |
| `MONGO_URI` | Event and unified API | Event database in the microservice runtime; the unified API uses this single Mongo URI for its models. |
| `BOOKING_MONGO_URI`, `NOTIFICATION_MONGO_URI`, `CV_MONGO_URI`, `MATCHING_MONGO_URI`, `ASSESSMENT_MONGO_URI` | Corresponding services | Service-specific Mongo database URI. |
| `AUTH_SERVICE_URL`, `EVENT_SERVICE_URL`, `BOOKING_SERVICE_URL`, `PAYMENT_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `ANALYTICS_SERVICE_URL`, `CV_SERVICE_URL`, `MATCHING_SERVICE_URL`, `ASSESSMENT_SERVICE_URL` | Gateway | Downstream service base URLs. |
| `SERVICE_REQUEST_TIMEOUT_MS` | Gateway, Booking, Analytics, Matching, Assessment | Positive integer; defaults to 5000 ms. |
| `PORT` | Each HTTP service | Listener port; Compose assigns distinct ports and the hosted unified API uses the platform-provided port. |
| `CORS_ORIGIN` | Gateway, unified API | Exact comma-separated browser origins (for example `https://app.example,https://admin.example`); wildcard origins are not supported. Leave unset for same-origin-only use. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | CV service, unified API | GitHub OAuth App credentials. The secret is server-side only and must not use a `VITE_` prefix. |
| `GITHUB_OAUTH_CALLBACK_URL` | CV service, unified API | Exact registered OAuth callback URL, normally `https://<app-domain>/api/github/oauth/callback`. |
| `FRONTEND_URL` | CV service, unified API | Frontend origin used after OAuth callback; defaults to `http://localhost:5173` for local development. |
| `VITE_API_URL` | Frontend build | API base URL; defaults to same-origin `/api`. |
| `API_GATEWAY_URL` | Vite development server | Proxy target for `/api`; Compose sets it to `http://api-gateway:8000`. |
| `RESEND_API_KEY`, `PASSWORD_RESET_FROM` | Unified API and Auth service | Resend API key and a sender address verified with Resend; required for password reset code delivery. `RESEND_FROM` is accepted as an alias for the sender address. |
| `INTERVIEW_AI_API_URL` | Assessment service, unified API | Optional OpenAI-compatible chat-completions endpoint for mock-interview feedback. |
| `INTERVIEW_AI_API_KEY` | Assessment service, unified API | Optional server-side provider key; never expose it through a `VITE_` variable. |
| `INTERVIEW_AI_MODEL` | Assessment service, unified API | Model identifier required when enabling the optional interview AI provider. |

CV uploads accept PDF files up to 5 MiB; service JSON limits allow the Base64-encoded request payload.

GitHub portfolio import is opt-in and unavailable until its OAuth App credentials, callback URL, and production frontend URL are configured. The integration requests `read:user` for account identity but no repository scopes, imports metadata for at most 100 recently updated public repositories, and does not persist the temporary OAuth access token or fetch repository contents. Candidates choose which imported repositories to include and author their own contribution details; imported metadata is not evidence that the candidate made any particular contribution. Set `GITHUB_OAUTH_CALLBACK_URL` to the public API callback route and register that exact URL with GitHub.

Mock Interview is a persistent practice workflow with role- and technology-area-specific questions, concept coverage feedback, practice topics, and a follow-up prompt. If all three `INTERVIEW_AI_*` settings are configured, a candidate may explicitly consent to sending the answer, question, target role, and technology area to that provider for educational feedback. AI requests are capped at five per candidate per minute using persistent MongoDB quota records that expire after one day. Provider failures or malformed responses fall back to checklist coaching. Without provider configuration or consent, only deterministic checklist feedback is used. Feedback is advisory, does not predict hiring outcomes, and does not verify claims in answers.

Password reset codes are six digits, expire after 10 minutes, and allow up to five verification attempts. Configure `RESEND_API_KEY` and `PASSWORD_RESET_FROM` in the deployed API environment to send them by email. The code is stored as a password hash and can only be used once.

## Deployment options and limitations

### Vercel: unified frontend and API

The root [vercel.json](vercel.json) builds the Vite frontend and rewrites `/api/*` to [api/index.js](api/index.js). That file is a **unified Express API implementation** containing Auth, internship, application, notification, CV, GitHub portfolio, matching, roadmap, assessment and mock-interview routes. It is not the API Gateway forwarding to independently deployed services. All its Mongo models use the same `MONGO_URI`/database, and Auth uses PostgreSQL. This is convenient for a single deployment but removes per-service deployment/scaling and database isolation; serverless execution also requires externally reachable persistent databases and suitable connection limits.

Configure `JWT_SECRET`, `MONGO_URI`, and either `DATABASE_URL` or the separate PostgreSQL `DB_*` settings in the Vercel project. For Neon, use its pooled connection URL with TLS enabled. To enable GitHub portfolio import:

1. Create a GitHub OAuth App under GitHub **Settings → Developer settings → OAuth Apps**. Set its homepage URL to `https://micro-service-mra.vercel.app`.
2. Set its **Authorization callback URL** exactly to `https://micro-service-mra.vercel.app/api/github/oauth/callback`.
3. In Vercel **Project → Settings → Environment Variables**, set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from that OAuth App, `GITHUB_OAUTH_CALLBACK_URL` to the exact callback URL above, and `FRONTEND_URL` to `https://micro-service-mra.vercel.app` (origin only). Apply these to the environments that should support this feature.
4. Redeploy after saving the environment variables.

Never use `VITE_` for the client secret or put it in source control. The Career Profile now checks `/api/github/status`, lists missing variable names or URL validation issues without exposing values, shows the exact callback URL, and disables Connect while configuration is incomplete. Set `CORS_ORIGIN` if requests are cross-origin. `VITE_API_URL` can remain `/api` for the same-origin Vercel setup.

### Render: unified API only

[render.yaml](render.yaml) starts `node api/index.js` as one unified Node web service; it does not deploy the individual microservices or the frontend. Supply the external MongoDB and PostgreSQL connection settings listed in the environment table. Deploy the frontend separately and point its `VITE_API_URL` at this API. This blueprint has not been live-deployed or verified against hosted databases.

### Independent production microservices

There is no production deployment definition with one independently built/deployed image per service, isolated credentials, network policy, secret management, or rolling lifecycle. Docker Compose is a local development topology only. Do not treat `npm run start:all` or the Vercel/Render unified APIs as evidence of independent production deployment.

## Tests

Run backend and frontend tests from the repository root:

```powershell
npm test -- --runInBand
npm run test --prefix frontend -- --run
npm run build --prefix frontend
```

These are local unit/component/build checks; they do not prove external database, container or hosted deployment health.
