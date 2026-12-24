# Solar deployment checks

On 2026-12-24 the Vercel dashboard confirmed project solar-abdulrahman (prj_aJBZLyBbX7Q3o7PWF7wByYIiwaqt), domain solar-abdulrahman.vercel.app, main at 16494716f57008e7f61e003b1d9fc9074708e2e5, Next.js on Node 24, with no custom build override. The V4.4.0 business logic, customer data, and Supabase schema are unchanged.

The first CI audit found issues in Next.js, semver and ws. The updated lockfile pins Next.js 15.5.31, semver 7.8.6 and ws 8.23.4. CI on f0d557b passed 706 tests and reported zero known production vulnerabilities.

After npm ci, run npm run check:deploy. GitHub and Vercel both use this command, so a high/critical production advisory, an unsuccessful audit, a unit test failure, or compilation failure stops the build. The audit requires npm registry access. The unit runner passes an allowlist of environment variables to the synthetic tests. Do not run browser/SQL integration scripts against production. The application uses its existing Supabase project across deployments, so use local fixtures for write tests.

The hardening branch skips automatic Vercel previews. The main branch deploys through the existing GitHub integration. Verify the deployment's source SHA, Ready status, and the signed-out entry page. Roll back to the previous healthy deployment if verification fails.
