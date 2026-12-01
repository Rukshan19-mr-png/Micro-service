# Runtime and deployment walkthrough

This guide describes repository behavior, not a production deployment claim. See [ARCHITECTURE.md](ARCHITECTURE.md) for the service and data-flow diagrams.

## Start the local service topology

From the repository root, with Docker Engine and Compose v2:

```powershell
docker compose --project-directory . -f infrastructure/docker-compose.yml up
```

Open the UI at `http://localhost:5173`. Browser API requests use `/api` and are proxied by Vite to the API Gateway at `http://localhost:8000`. Only those two application ports are host-published; backend service endpoints are reachable on the Compose network. PostgreSQL and MongoDB ports are bound to loopback for local development tools.

The Compose stack uses named volumes and health-gated startup dependencies. The development defaults are not production credentials. MongoDB authentication and production secrets are not configured by this local topology.

To stop the stack without deleting data:

```powershell
docker compose --project-directory . -f infrastructure/docker-compose.yml down
```

## Implemented request paths

- Login and registration go through the Gateway to Auth; Auth persists users in PostgreSQL and issues JWTs.
- Internship reads and writes go through the Gateway to Event.
- Applications go through the Gateway to Booking. Booking synchronously contacts Event, Payment, Notification and (when supplied) CV.
- Profile/CV operations go through the Gateway to CV.
- Match and roadmap operations go through the Gateway to Matching.
- Assessment operations go through the Gateway to Assessment. Assessment verifies the forwarded JWT and uses Event/Booking to verify internship ownership and derive applicants.
- Metrics go through the Gateway to Analytics, which reads Event and Booking and returns aggregate counts only.

These are REST calls, not broker-backed events. Payment is an in-memory success stub. See the architecture guide for the authentication gaps and timeout/health/logging behavior.

## Deployment modes

- **Docker Compose:** local development with separate service containers. The repository is bind-mounted and each service installs dependencies at startup; this is not a production image pipeline.
- **Vercel:** configured as a single frontend plus unified Express API entry at `api/index.js`. It does not deploy independent microservices and needs persistent external MongoDB and PostgreSQL configuration.
- **Render:** `render.yaml` starts only the unified API process. The frontend and external databases must be supplied separately.
- **`npm start`:** workstation launcher for all services plus Vite; it requires local PostgreSQL and MongoDB.

The Vercel and Render manifests have not been verified by a live hosted deployment. Do not interpret them as evidence of independent production service deployment.

## Validation commands

```powershell
npm test -- --runInBand
npm run test --prefix frontend -- --run
npm run build --prefix frontend
```

These commands check local unit/component behavior and the frontend build. They do not validate hosted services, external credentials, database failover, or production network security.
