# Design sources

The Quaestor UI was designed as Design-canvas components (`*.dc.html`). These are the sources of truth for markup
and look. `scripts/dc2jsx.mjs` converts each into a React class component in `src/dc/` (template -> `template(v)`,
logic class kept as written, extending `DCLogic`), with its own CSS scoped to the component.

```bash
node ../../scripts/dc2jsx.mjs design src/dc Bot Story Main Demo Docs App
```

Live data and wallet actions are passed in as props by `src/components/*Container.tsx`. Edit the `.dc.html` here,
then regenerate; don't hand-edit `src/dc/*.jsx`.
