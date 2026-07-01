# 🌿 Thyme Table — Recipe & Meal Planner

A full-stack web app for searching recipes, saving favorites, planning a week of meals, and auto-generating a shopping list from that plan.

Built with **zero external runtime dependencies** — just Node.js's built-in `http`, `fs`, and `crypto` modules on the backend, and vanilla HTML/CSS/JS on the frontend. That means `npm install` has nothing to download, and there's no build step: clone it and run it.

## Features

- **Auth** — registration and login with `scrypt` password hashing and HTTP-only session cookies (no plaintext passwords, no JWT-in-localStorage XSS risk)
- **Recipe search** — queries the free [TheMealDB](https://www.themealdb.com/api.php) API by name/cuisine/category
- **Graceful offline fallback** — if the external API is unreachable (no internet, firewall, rate limit), the app automatically falls back to a bundled local dataset so search, planning, and shopping lists all keep working
- **Favorites** — save/unsave recipes per user
- **Weekly meal planner** — a 7-day × 3-meal grid; assign any recipe to any slot
- **Auto-generated shopping list** — aggregates ingredients across every recipe currently in your meal plan
- **Session-based access control** — planner/favorites/shopping-list routes are protected server-side, not just hidden in the UI

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Server | Node.js `http` module | No framework overhead; shows understanding of what Express abstracts away |
| Data storage | JSON files (`data/*.json`) | Simple, inspectable, zero setup — see "Swapping in a real database" below |
| Auth | `crypto.scrypt` + random session tokens in HTTP-only cookies | Built-in, no bcrypt dependency needed |
| Frontend | Vanilla JS, `fetch`, no framework | No build step, loads instantly, easy to read |
| External API | TheMealDB (free, no key) | Real third-party integration with a resilience layer |

## Getting started

```bash
git clone <your-repo-url>
cd recipe-meal-planner
npm install     # no packages to install — just validates the project
npm start
```

Then open **http://localhost:3000**.

That's it — no `.env` file, no database to provision, no API key to obtain.

## How it works

```
public/            → frontend (index.html, styles.css, app.js)
server.js          → HTTP server + router + all API route handlers
lib/db.js          → tiny JSON file "database" with a write queue
lib/auth.js        → password hashing, session creation/lookup, cookies
lib/recipes.js      → TheMealDB client with a local-dataset fallback
data/local-recipes.json → bundled offline recipe dataset
data/*.json         → auto-created at runtime (users, favorites, meal plans)
```

Requests to `/api/*` are routed in `server.js` through a small pattern matcher that supports dynamic segments (e.g. `/api/recipes/:id`) without needing a routing library. Everything else is served as a static file from `public/`.

## API overview

| Method | Route | Auth required | Description |
|---|---|---|---|
| POST | `/api/register` | — | Create an account |
| POST | `/api/login` | — | Start a session |
| POST | `/api/logout` | — | End a session |
| GET | `/api/me` | ✓ | Current user |
| GET | `/api/recipes/search?q=` | — | Search recipes |
| GET | `/api/recipes/random?count=` | — | Random recipes |
| GET | `/api/recipes/:id` | — | Recipe detail |
| GET/POST | `/api/favorites` | ✓ | List / add favorites |
| DELETE | `/api/favorites/:id` | ✓ | Remove a favorite |
| GET/POST | `/api/mealplan` | ✓ | List / assign a meal plan slot |
| DELETE | `/api/mealplan/:id` | ✓ | Remove a plan entry |
| GET | `/api/shoppinglist` | ✓ | Aggregated ingredients for your plan |

## Design decisions worth mentioning in an interview

- **Resilience over a hard dependency**: the app never fully breaks just because a third-party API is down — it degrades to a local dataset and tells the user via a small "Offline dataset" badge.
- **Server-side auth checks, not just UI hiding**: every protected route re-verifies the session cookie server-side; a curious user can't just call `fetch('/api/favorites')` from devtools without a valid session.
- **No framework, on purpose**: demonstrates the fundamentals (routing, sessions, static file serving) that frameworks like Express normally hide.

## Known limitations / what I'd do differently at scale

- Sessions are stored in memory — they reset if the server restarts, and won't work across multiple server instances. In production: Redis-backed sessions.
- JSON-file storage has no real concurrency guarantees beyond a simple write queue. In production: Postgres/MongoDB with proper indexing.
- No rate limiting on auth endpoints.

These are called out deliberately — they're natural talking points for "what would you improve" in an interview.

## Deploying

Works on any platform that runs Node (Render, Railway, Fly.io, a VM, etc.). Set the `PORT` environment variable if your host requires it; the app already reads `process.env.PORT`.

## License

MIT — do whatever you'd like with it.
