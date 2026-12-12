# Playground

HTML5 games built for **iPhone 18 Pro, one-handed portrait gameplay**. Static site deployed on GitHub Pages (`.github/workflows/deploy.yml` + `scripts/build-pages.sh`); dependencies or build steps are fine as long as the output runs statically. See `README.md` for repo layout and `shared/` helpers.

## Rules

- **One-handed portrait on iPhone 18 Pro.** Touch targets ≥44px, nothing important in the top corners. Play comfortably with one thumb.
- **No `black-translucent` status bar.** Keep `apple-mobile-web-app-status-bar-style` set to `black` (translucent triggers iOS WebKit bug 301108).
- **Use `shared/storage.js` (`createStore`), never raw `localStorage`.** Otherwise PR previews (`…/pr/<number>/`) overwrite `main` saves.
- **Keep `scripts/stamp-build.mjs` working.** Deploy rewrites HTML to inject a `?v=<sha>` import map, so game pages must not include their own `<script type="importmap">`, and any CSS loaded dynamically from JS must keep the `?v=` query from `import.meta.url`.

## Scaffolding & Git

- Scaffold new games with `npm run new -- <id> "<Title>" "<emoji>" "<one-line blurb>"`. Keep `shared/` minimal; use `docs/<id>/` for multi-turn design notes if needed.
- Work on a branch and land via a **squash-merged PR** into `main` (linear history, no merge commits, terse imperative commit message). Merging deploys to GitHub Pages.
- If a deploy fails in ~1s with no step logs, check GitHub Settings → Environments → `github-pages` → Deployment branches (agent proxies cannot edit settings or delete refs).
