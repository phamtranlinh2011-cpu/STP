# STP – Vercel Build Fix

## Changes in this patch

1. `src/lib/firebase/admin.ts`: convert Google Service Account JSON fields (`project_id`, `client_email`, `private_key`) into the camelCase property names expected by Firebase Admin SDK `ServiceAccount` (`projectId`, `clientEmail`, `privateKey`).
2. `package.json`: pin the project to Node.js `22.x` for Vercel instead of the open-ended `>=22.13.0` range.
3. `.nvmrc`: align local Node selection to major version `22`.
4. `package.json`: allow install scripts only for the exact versions found in the supplied Vercel install log:
   - `@firebase/util@1.15.3`
   - `protobufjs@7.6.6`
5. `tsconfig.json`: include `.next/dev/types/**/*.ts`, the path Next.js added automatically during the previous build.

## Verify locally

From the repository root:

```bash
node -v
npm install
npm run audit:source
npm run typecheck
npm run lint
npm run build
```

Use Node.js 22.x. Commit the generated `package-lock.json` after `npm install` so Vercel installs a reproducible dependency tree.

## Warnings that are not the build failure

- `packages are looking for funding`: informational npm notice.
- `node-domexception` and `uuid@9` deprecation notices: transitive dependency notices; they are not TypeScript/Next build errors by themselves.
- `eslint@9.39.5` deprecation notice: the lint dependency stack should be reviewed separately; it does not explain a build failing immediately after `npm run build` starts.
- `Unknown env config "cache-dir"`: no `.npmrc` in this project defines `cache-dir`; check Vercel Project Settings / environment variables for an externally supplied `npm_config_cache_dir` or `NPM_CONFIG_CACHE_DIR`. It is an npm configuration warning, not the Firebase Admin TypeScript error.

## Important limitation

The Vercel log supplied in the support message ends immediately after `Running "npm run build"`; it does not contain the actual final compiler/build error. The GitHub `main` branch was also checked and still had the old `cert({ ...serviceAccount, private_key: ... })` code, which is incompatible with the Firebase Admin SDK `ServiceAccount` type. This patch fixes that known TypeScript issue, but a successful production build must be confirmed by the next Vercel deployment or by `npm run build` locally.
