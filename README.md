# Brand Workspace — React + Tailwind CSS

## Requirements
- Node.js 20 or newer
- npm 10 or newer

## Run locally
```bash
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`).

## Production build
```bash
npm run build
npm run preview
```

## Tests
```bash
npm test
```

## Pages
- `/` — Home dashboard
- `/add-influencer-campaign` — Add Influencer Campaign Details
- `/editing-go-live` — Editing & Go-Live
- `/agency-details` — Agency Details (add/edit agency contacts with system-generated audit fields)
- Any other path renders a blank page inside the application shell.

## Project structure
- `src/components/` — Header, collapsible Sidebar, Footer, campaign filters, campaign table, edit and approval dialogs, and view configuration.
- `src/pages/` — Home, campaign entry, performance editing, agency details and blank fallback pages.
- `src/utils/api.js` — Every API call the app makes (HTTP to the backend). The API address is in `src/utils/apiConfig.js`.
- `backend/` — The backend: Node + SQLite, tables per `Brand_Workspace_Backend_ERD.excalidraw`. See `backend/README.md`.
- `src/localApi/` — Browser mode only: runs the backend's own routes and services inside the page, with SQLite (sql.js) saved in the browser's IndexedDB.
- `src/index.css` — Tailwind CSS v4 entry point and small global base layer.

## Styling
- React is the application framework and JavaScript/JSX remains the programming language.
- Tailwind CSS v4 is integrated through the official Vite plugin.
- The application shell (layout, header, sidebar, footer) uses Tailwind utility classes.
- Existing feature-specific dashboard styles are retained within their corresponding JSX modules where they support the current table, filter, dialog and legacy DOM interaction behaviour. Tailwind utilities are available to continue migrating those feature styles without changing the data or business logic.
- No separate component CSS files are used.

## Running locally
Two terminals from the project root:

```bash
npm run backend   # API on http://localhost:4000/api/v1, data in backend/data/brand_workspace.db
npm run dev       # the app; Vite forwards /api to the backend
```

Sign in with `admin@yesmadam.com` / `admin123` (more sample accounts in `backend/README.md`).

## Behaviour
- Every page loads and saves through `utils/api.js`, which calls the backend; data is stored in SQLite and survives refreshes.
- Campaign edits, approval / editor / perf status updates, agencies, categories and services are all saved by the backend.
- Saved views are frontend-only config (`utils/savedViews.js`); changes last until the page is refreshed.
- Formula validation is performed in the frontend for the supported arithmetic expression syntax.
- The dashboard includes multi-select filters, saved views, custom formula metrics, approval history, campaign editing and CSV export.
- Campaign data remains tabular on narrow screens with horizontal scrolling.
- Unknown routes render a blank page inside the application shell.

## Browser mode (prototype, no server)

The backend code can also run inside the page, so the app works on GitHub Pages with no server.
Each browser keeps its own copy of the data (starting from the sample data); nobody else sees it.
"Reset demo data" on the sign-in page goes back to the sample data.

| Command | What it does |
|---|---|
| `npm run dev:browser` | Run the app locally in browser mode (no `npm run backend` needed) |
| `npm run build:browser` | Build in browser mode into `dist/` |
| `npm run deploy` | Build in browser mode and publish to GitHub Pages |
| `npm run deploy:server` | Build for a real hosted backend and publish to GitHub Pages |

## Deploying with a real backend

Host the backend (set `CORS_ORIGINS=https://<username>.github.io` and a strong `JWT_SECRET` on it), then:

```bash
VITE_API_BASE_URL=https://<your-api>/api/v1 npm run deploy:server
```

Browser mode is then unused; `src/localApi/` and the `sql.js` dependency can be deleted.
