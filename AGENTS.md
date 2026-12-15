# Working on FinSight AI

FinSight AI is a public B2B portfolio demo for conversational financial analytics. Ask FinSight is its flagship. DocFlow AI covers invoice extraction and human review. FinSight starts from structured synthetic accounting exports and demonstrates what can be learned from them.

## Project references

- [Requirements and accounting rules](docs/01-requirements.md)
- [UI/UX specification](docs/02-ui-ux.md)
- [Architecture and security](docs/03-architecture.md)
- [Milestones and acceptance criteria](docs/04-implementation-plan.md)
- [Progress, evidence and open decisions](docs/05-progress.md)

Keep policy and formulas in their owning document. Update progress with the actual verification environment, results and remaining gaps. Preserve the Workers AI experiment and both results under [experiments/workers-ai](experiments/workers-ai/README.md).

## Implementation guardrails

- Keep the application in one TypeScript project with React, Vite, Tailwind, customized shadcn/ui primitives, Recharts and Lucide. Use a Cloudflare Worker with static assets, D1 and Workers AI. The approved V1 model is `@cf/zai-org/glm-4.7-flash`.
- Use synthetic records and display their provenance. D1 is the application source of truth. Store GBP as integer pence. Share one analytics layer between Overview and Ask FinSight. Keep period boundaries, reporting dates, missing values and financial signs explicit.
- Keep model tools allowlisted, strongly typed, bounded and read-only. Validate every argument before executing fixed, parameterized SQL. Never execute model-generated SQL or let the model provide authoritative figures. Expose executed tools, sources and formulas through response metadata. Keep hidden model reasoning private.
- Protect the public AI route with server-validated Turnstile, durable global and per-visitor quotas, bounded context and explicit failure states. Keep secrets in server-side configuration. Keep provider calls outside routine tests.
- Follow M1–M6 in order and prefer the smallest implementation that satisfies acceptance criteria. Avoid paid services, extra hosting, live accounting integrations, authentication, multi-tenancy and unsupported adoption or performance claims. Provisioning, deployment and genuine inference tests belong to their authorized milestones.
