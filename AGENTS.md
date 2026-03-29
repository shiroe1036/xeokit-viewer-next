<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Project Guidelines

See [README.md](README.md) for the product overview, usage flows, and xeokit license note. Keep this file focused on coding-critical rules.

## Code Style

- Use strict TypeScript and the existing `@/*` path alias from [tsconfig.json](tsconfig.json).
- Follow the App Router structure already used in [src/app/page.tsx](src/app/page.tsx) and [src/app/layout.tsx](src/app/layout.tsx).
- Keep user-facing copy in French, while leaving identifiers, imports, and types in English.
- Reuse the existing Tailwind v4 theme tokens and fonts from [src/app/globals.css](src/app/globals.css) instead of introducing a parallel styling system.

## Architecture

- The main flow is [src/app/page.tsx](src/app/page.tsx) -> [src/components/xkt-viewer-entry.tsx](src/components/xkt-viewer-entry.tsx) -> [src/components/xkt-viewer-app.tsx](src/components/xkt-viewer-app.tsx).
- Keep xeokit and WebGL code client-only. Use `dynamic(..., { ssr: false })` with a static shell for loading states when rendering the viewer.
- xeokit types are declared locally in [src/types/xeokit-source-modules.d.ts](src/types/xeokit-source-modules.d.ts) because the SDK is imported from source `.js` paths.

## Build and Test

- Install dependencies with `npm install`.
- Start development with `npm run dev`.
- Validate changes with `npm run lint` and `npm run build`.
- There is no automated test suite in this repo yet.

## Conventions

- Multiple local `.xkt` files are intentionally assembled into an in-memory manifest before loading. Preserve that behavior when editing upload or parsing logic in [src/components/xkt-viewer-app.tsx](src/components/xkt-viewer-app.tsx).
- Remote `.json` URLs are treated as xeokit manifests. Direct `.xkt` URLs load as single models.
- For repo-wide behavior or runtime details, link back to [README.md](README.md) instead of copying its content into instruction files.
