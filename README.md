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
- `/edit-performance-details` — Performance
- `/agency-details` — Agency Details (add/edit agency contacts with system-generated audit fields)
- Any other path renders a blank page inside the application shell.

## Project structure
- `src/components/` — Header, collapsible Sidebar, Footer, campaign filters, campaign table, edit and approval dialogs, and view configuration.
- `src/pages/` — Home, campaign entry, performance editing, agency details and blank fallback pages.
- `src/utils/api.js` — Dummy API functions. Replace the function internals with backend requests when ready.
- `src/utils/mockData.js` — Sample campaign data and shared field-group definitions.
- `src/index.css` — Tailwind CSS v4 entry point and small global base layer.

## Styling
- React is the application framework and JavaScript/JSX remains the programming language.
- Tailwind CSS v4 is integrated through the official Vite plugin.
- The application shell (layout, header, sidebar, footer) uses Tailwind utility classes.
- Existing feature-specific dashboard styles are retained within their corresponding JSX modules where they support the current table, filter, dialog and legacy DOM interaction behaviour. Tailwind utilities are available to continue migrating those feature styles without changing the data or business logic.
- No separate component CSS files are used.

## Prototype behaviour
- Home loads campaigns, field groups and saved views through `utils/api.js`.
- Add Campaign and Edit Performance Details use the same in-memory dummy API store.
- Campaign edit and approval history actions update the shared campaign store.
- View configuration persists through the API abstraction and browser storage in this prototype.
- Formula validation is performed in the frontend for the supported arithmetic expression syntax.
- The dashboard includes multi-select filters, saved views, custom formula metrics, approval history, campaign editing and CSV export.
- Campaign data remains tabular on narrow screens with horizontal scrolling.
- Unknown routes render a blank page inside the application shell.

The prototype uses dummy in-memory data. Refreshing the browser resets campaign and view changes made in the in-memory API store; view configuration is additionally retained by browser local storage. Backend persistence and authentication are not included.
