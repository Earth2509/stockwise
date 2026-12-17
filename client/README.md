# StockWise frontend

React, TypeScript, and Vite provide the client application. Tailwind CSS supplies the styling system, React Router manages navigation, Lucide provides interface icons, and Recharts is installed for the dashboard charts.

## Development

From the repository root, run the API and the frontend in separate terminals.

```sh
npm --prefix server run dev
npm --prefix client run dev
```

Open [StockWise](http://127.0.0.1:5173/). The frontend proxies `/api` requests to `http://127.0.0.1:4000` and checks `GET /api/health` to display the connection status. Start the backend using its normal local configuration. If the API listens on another port, set `STOCKWISE_API_TARGET` in the frontend terminal to its URL before starting Vite.

| Route | Purpose |
| --- | --- |
| `/` | Dashboard workspace and navigation |
| `/products` | Product management page foundation |
| `/categories` | Category management page foundation |
| `/inventory` | Inventory management page foundation |
| `/sales` | Sales management page foundation |

These routes share a responsive navigation layout. Authentication, data-driven screens, and chart integration will be implemented in the subsequent frontend steps.

## File structure

- `src/layouts/` contains the application shell and navigation definitions.
- `src/pages/` contains the dashboard workspace, routed page foundations, and not-found page.
- `src/components/` contains shared UI components.
- `src/lib/` contains client API functions.
- `src/index.css` imports Tailwind CSS and defines the base design tokens.

## Checks

```sh
npm --prefix client run lint
npm --prefix client run build
npm --prefix client run preview
```

Production deployments should serve the built SPA and forward `/api` to the backend. Configure the web server to serve `index.html` for client routes.

See [Tailwind CSS with Vite](https://tailwindcss.com/docs/installation/using-vite) and [React Router installation](https://reactrouter.com/start/declarative/installation).
