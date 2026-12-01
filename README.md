# MERN E-commerce Management System

A production-oriented e-commerce platform. It has a responsive customer storefront and a role-based admin dashboard, and is built with MongoDB, Express, React and Node.js.

> **Status:** Phases 0–3 are implemented: foundation, customer authentication & accounts (1), RBAC, staff, audit log and the admin dashboard (2), and catalogue management with categories, brands, products, variants, inventory and image uploads (3). Phase 4 (storefront browsing) connected the storefront to the real catalogue: home, listings, category and brand pages, product pages with variant selection, and search all use the public API. Phases 5–7 added the shopping cart (server cart for customers, guest bag merged at sign-in), checkout (shipping methods, server-calculated totals, idempotent order placement with stock deduction) and order management (customer order history and cancellation, admin order list, status workflow, notes, COD payment recording). Phase 8 added manual payments: bKash, Nagad and SSLCommerz (used manually) are configurable methods; customers submit the transaction details and staff verify them in `/admin/payments`. **No payment gateway is integrated.** See [`docs/DEVELOPMENT_ROADMAP.md`](docs/DEVELOPMENT_ROADMAP.md).

## Features (planned)

These are the v1 goals; they arrive phase by phase per the roadmap. **Built so far:** customer registration, email verification, sign-in, password reset/change, profile and address book (Phase 1); staff sign-in, invitations, roles & permissions, audit log and the admin layout (Phase 2); admin catalogue management: category tree, brands, products with variants and publishing rules, product images, stock adjustments with history (Phase 3); the storefront on the real catalogue (home, listings, product details with variants, server-side search; Phase 4); cart, checkout and order management with cash on delivery (Phases 5–7); manual payment submission and staff verification (Phase 8); the admin dashboard with sales analytics (revenue chart by day/week/month/year, top products) and live order, payment, stock and activity widgets (first part of Phase 9). Transactional email goes through Resend, with Super Admin switches for the optional emails. Everything else below is still planned.

**Storefront:** homepage with banners · catalogue with search, category/brand/price/rating filters, sorting and pagination · product variants · cart (guest + account) · wishlist · multi-step checkout (Cash on Delivery and manually verified bKash/Nagad/SSLCommerz payments) · coupons · account, addresses, order history & tracking · reviews & ratings · email verification & password reset.

**Admin:** dashboard & analytics · products, categories, brands, inventory · orders, shipments, refunds · customers · coupons, automatic discounts, banners · review moderation · payments · shipping zones · settings · roles & permissions · audit logs.

## Tech Stack
| Layer | Installed now | Planned |
|---|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS v4, Redux Toolkit + RTK Query, Axios, React Router 8, React Hook Form + Zod | |
| Backend | Node.js 24 (`^24.15.0`), Express 5, Mongoose 9, Zod, helmet, cors, express-rate-limit, pino, argon2 (argon2id), jose (JWT), resend (email API), multer (uploads), sharp (image validation and re-encoding) | |
| Database | MongoDB replica set (required for transactions); currently MongoDB Atlas in development | |
| Integrations | Email through the Resend API (verification, password reset and its confirmation, staff invitations, welcome, order placed, order delivered; optional emails switchable by the Super Admin), AWS S3 image storage with CloudFront for public images and a private prefix for payment screenshots (ADR-024) | Hosted image storage (e.g. Cloudinary, needs approval); payment gateways are not planned yet |
| Tooling | npm workspaces, ESLint, Prettier, Vitest, Supertest, mongodb-memory-server, Testing Library, GitHub Actions (workflow added, not yet run) | Playwright E2E (Phase 10) |

## Repository Structure
```
mern-ecommerce/
├── backend/            # Express REST API  (@shop/backend)
├── frontend/           # React SPA         (@shop/frontend)
├── packages/shared/    # Shared constants & Zod schemas (@shop/shared)
├── docs/               # Requirements, architecture, schema, API, security, roadmap, conventions
├── CLAUDE.md           # Working rules for AI assistants & contributors
└── package.json        # Workspace root
```

## Getting Started
**Prerequisites:** Node.js 24 (`^24.15.0`; `nvm use` → 24), npm ≥ 10, and MongoDB as a **replica set**. `MONGODB_URI` must include a database name.

- **MongoDB Atlas (current development setup):** put your cluster's connection string in `backend/.env` only, e.g. `mongodb+srv://<user>:<password>@<cluster-host>/mern_ecommerce?retryWrites=true&w=majority`. Atlas clusters are replica sets. Allow your IP under Atlas → Network Access. Never put the real string in `.env.example`.
- **Docker (optional, not yet verified):** `docker compose up -d` provides a local single-node replica set. Requires Docker Desktop; then use `MONGODB_URI=mongodb://localhost:27017/mern_ecommerce?replicaSet=rs0`.

```bash
git clone <repo-url> && cd mern-ecommerce
npm install

cp backend/.env.example backend/.env       # then fill in real values (Atlas URI)
cp frontend/.env.example frontend/.env

# docker compose up -d                      # optional: local MongoDB (rs0) on 27017
# npm run seed -w backend                   # system roles + first super admin (set SEED_SUPER_ADMIN_* first)
npm run dev                                 # API on :5000, web on :5173
```

Generate strong secrets with:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### Authentication & email setup (Phase 1)
Customer accounts need these in `backend/.env` (full list and comments in `backend/.env.example`):

| Variable | Purpose |
|---|---|
| `JWT_ACCESS_SECRET` | Signs access tokens. ≥ 32 random characters. The placeholder is allowed locally (with a warning) and refused in production |
| `CLIENT_URL` | Storefront origin used in email links (e.g. `http://localhost:5173`) |
| `COOKIE_SECURE` | `false` on http://localhost, **`true` in production** (HTTPS) |
| `EMAIL_PROVIDER` | `resend` (the only provider) |
| `RESEND_API_KEY` | Resend API key (`re_…`, "Sending access" only). Server-only: never in a `VITE_*` variable. Without it no email is sent: forgot-password, staff invitations (and registration while email verification is ON) return `503 EMAIL_NOT_CONFIGURED` |
| `EMAIL_FROM` | Required with the key: `"Shop <no-reply@your-domain>"` on a domain verified in Resend |
| `EMAIL_REPLY_TO` | Optional: where customer replies go (e.g. your support inbox) |

Tokens are httpOnly cookies (no token in JavaScript). In development the Vite proxy keeps the SPA and API on one origin; in production the SPA and API must be same-site and `CORS_ORIGINS` must list the SPA origin. Details: `docs/ARCHITECTURE.md` §5 and `docs/SECURITY.md` §2, §5.

### Email with Resend
1. Create an account at resend.com.
2. **Domains → Add domain** (a subdomain such as `mail.your-shop.com` keeps your main domain's mail separate). Add the DNS records Resend shows (SPF/return-path and DKIM; a DMARC record is recommended) at your DNS host and wait until the domain shows **Verified**. Until then Resend only delivers to your own account address.
3. **API Keys → Create API key** with **Sending access** (optionally limited to that domain). Copy it once.
4. In `backend/.env`: `RESEND_API_KEY=<the key>`, `EMAIL_FROM="Your Shop <no-reply@mail.your-shop.com>"` (an address on the verified domain), optionally `EMAIL_REPLY_TO`. Remove any old `SMTP_*` lines (they are ignored). Restart the API: the startup warning about `RESEND_API_KEY` disappears.
5. Test: request a password reset at `/forgot-password`, then check **Resend → Emails** for the delivery.

**Which emails are sent:** security emails (email verification, forgot password, password reset confirmation, existing-account notice) are always sent. The Super Admin can switch the optional ones (account welcome, staff invitation, order placed, order delivered; all ON by default) in **Admin → Settings → Email notifications**; other staff see the switches read-only. While staff invitation emails are OFF, staff cannot be invited. Emails go out after the request finishes, so a Resend problem never blocks registration, checkout or order updates (failures are logged without addresses or content; there is no retry queue yet). The store name, logo and support contacts in emails come from **Settings → Store identity**; logos are linked from `CLIENT_URL`, so they only show in real inboxes once the shop is deployed (and some Outlook versions do not display WebP).

### Image storage: AWS S3 + CloudFront (ADR-024)
All images live in **one S3 bucket**; there is no local storage and no fallback:

| Prefix | What | Who can read it |
|---|---|---|
| `public/` | product, category and brand images, the store logo, home banner images | everyone, **only through CloudFront** (Origin Access Control) |
| `private/payments/` | bKash/Nagad payment screenshots | nobody directly: after checking access (the order's owner, or staff with `payment:read`) the API redirects to a **presigned URL that expires after 60 seconds** |

Uploads accept JPEG, PNG, WebP and AVIF (checked by content, at most `UPLOAD_MAX_FILE_SIZE_MB`), are re-encoded to WebP without metadata by `sharp` and stored under a random key (`<32 hex>.webp`). If S3 is not configured or fails, the upload answers `503 STORAGE_UNAVAILABLE` and nothing is saved. Details: `docs/SECURITY.md` §8.

| Variable (`backend/.env`, server-only) | Purpose |
|---|---|
| `STORAGE_PROVIDER` | `s3` (the only provider) |
| `AWS_REGION` | the bucket's region, e.g. `ap-south-1` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | an IAM user limited to this bucket (policy below). Leave both empty if the host gives the API an IAM role |
| `AWS_S3_BUCKET` | the bucket |
| `AWS_S3_PUBLIC_BASE_URL` | https URL of the CloudFront distribution, no trailing slash, e.g. `https://d1234abcd.cloudfront.net` (image URLs become `<base>/public/<key>.webp`) |
| `UPLOAD_MAX_FILE_SIZE_MB` | largest accepted upload (default 5) |

`AWS_S3_BUCKET`, `AWS_REGION` and `AWS_S3_PUBLIC_BASE_URL` go together and are required in production. Never put any of them in a `VITE_*` variable.

**AWS setup (once):**
1. **S3 → Create bucket** in your region. Keep **Block all public access ON** and **Object Ownership: Bucket owner enforced** (ACLs disabled). Default encryption SSE-S3 is fine. Optionally add a lifecycle rule nothing depends on (none is needed).
2. **CloudFront → Create distribution**, origin = the bucket (the S3 REST endpoint, not "website"), **Origin access: Origin access control (OAC)** (create one, signing "Always"). Viewer protocol: Redirect HTTP to HTTPS. Allowed methods: GET, HEAD. Cache policy: CachingOptimized. Optionally set a custom domain with an ACM certificate.
3. **Bucket policy** — allow CloudFront to read **only `public/`** (so `private/payments/` can never be fetched through the CDN):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Sid": "CloudFrontReadsPublicImagesOnly",
       "Effect": "Allow",
       "Principal": { "Service": "cloudfront.amazonaws.com" },
       "Action": "s3:GetObject",
       "Resource": "arn:aws:s3:::YOUR_BUCKET/public/*",
       "Condition": { "StringEquals": { "AWS:SourceArn": "arn:aws:cloudfront::ACCOUNT_ID:distribution/DISTRIBUTION_ID" } }
     }]
   }
   ```
4. **IAM → user (or role) for the API** with only this inline policy (no `s3:*`, no other bucket, no ACL or policy permissions):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Sid": "ShopImages",
       "Effect": "Allow",
       "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
       "Resource": ["arn:aws:s3:::YOUR_BUCKET/public/*", "arn:aws:s3:::YOUR_BUCKET/private/payments/*"]
     }]
   }
   ```
   (`HeadObject` is covered by `s3:GetObject`.) Create an access key for it and put it in `backend/.env` only.
5. Set the AWS variables, restart the API, upload an image in the admin and open its URL: it must load from `<AWS_S3_PUBLIC_BASE_URL>/public/…`, while `https://<bucket>.s3.<region>.amazonaws.com/public/…` must answer **403**.

**Without CloudFront (simpler, less protected):** set `AWS_S3_PUBLIC_BASE_URL=https://<bucket>.s3.<region>.amazonaws.com`, turn off only the two *bucket policy* settings of Block Public Access (keep the two ACL settings on), and use a bucket policy that allows `"Principal": "*"` the action `s3:GetObject` on `arn:aws:s3:::YOUR_BUCKET/public/*` only. Payment screenshots under `private/payments/` stay private (presigned URLs only) and the bucket cannot be listed. You lose the CDN cache and HTTPS on a custom domain; switching to CloudFront later only changes `AWS_S3_PUBLIC_BASE_URL` for new uploads.

**Images stored before S3 (not migrated, no longer served).** Files in `backend/uploads/` and payment screenshots in `backend/uploads-private/` are left exactly where they are: nothing moves them, rewrites their database references or deletes them, and the application no longer serves them (there is no `/uploads` route). Products, categories, brands, the logo or banner slides that still point at an old `/uploads/…` URL show a broken image until an admin uploads the image again (the new upload goes to S3 and replaces the reference); old payment screenshots answer 404 `SCREENSHOT_NOT_FOUND`. Delete the old folders yourself whenever you no longer need them.

### Cart, checkout & orders (Phases 5–7)
- **MongoDB must be a replica set** (also locally): placing and cancelling orders use multi-document transactions (stock, movements, order, cart and audit entry together). A standalone `mongod` cannot run them, so checkout fails there; start a single-node replica set (`mongod --replSet rs0` + `rs.initiate()`, or the optional Docker Compose file). The API logs a warning at startup when the server is not a replica set.
- **Create a shipping method first:** checkout offers only active methods from `/admin/shipping` (needs `shipping:manage`). There is no seeded default.
- Payment is **cash on delivery** only; staff record the payment in `/admin/orders/:id` once the order shipped. No payment provider or credentials are needed.
- Customers must be signed in to check out (and verified, if **Require Email Verification** is ON in `/admin/settings`; it is OFF by default); guests keep a bag in the browser that is merged into their cart when they sign in.

### Store currency: BDT (৳)
The store sells in **Bangladeshi Taka (BDT, ৳)** everywhere: storefront, cart, checkout, orders, payments and admin. Amounts are integer minor units (poisha): `125000` = ৳1,250.
- **Orders and payment submissions store their currency** and are always shown in it. Orders placed while the store used USD stay USD orders (shown as "USD 81", never as taka) and are not converted; open ones cannot take bKash/Nagad submissions.
- **Product/variant prices and shipping fees are stored without a currency** and are now read as BDT. A database whose prices were entered in dollars therefore shows ৳38 for a $38 item. Run `npm run currency:audit -w backend` (read-only) to see what is affected, then re-enter those prices and fees in taka in the admin. Nothing is converted automatically.

### Manual payments (Phase 8)
- `npm run seed -w backend` adds the payment methods: cash on delivery, **bKash and Nagad (enabled, manual Send Money)** and **SSLCommerz (a gateway, disabled)**. bKash and Nagad have no account number (nothing is hard-coded): enter the shop's receiving number in `/admin/payment-methods` and they appear at checkout. SSLCommerz is kept in the configuration for a future integration; it cannot be enabled until a real integration exists, and is never shown to customers.
- **Existing databases** (seeded with the earlier defaults, where bKash/Nagad were disabled and SSLCommerz was a "manual" method): `npm run payments:migrate -w backend` prints what it would change (dry run); `npm run payments:migrate -w backend -- --apply --confirm-db=<database>` enables bKash and Nagad and turns SSLCommerz into a disabled gateway. It never touches account numbers, instructions, orders or submissions, and every change is audited. If you disabled bKash or Nagad on purpose, disable them again afterwards (or switch them in `/admin/payment-methods` instead of running it).
- Payment screenshots are stored in the S3 bucket under `private/payments/` (never public; see "Image storage").
- **Upgrading an existing database:** the seed does not change existing roles, so Admin, Order Manager and Support do not get the new `payment:*` / `payment_method:*` permissions automatically. Run `npm run roles:report -w backend` and grant them in `/admin/roles` (audited).
- No gateway, provider API, webhook or credential is involved.

### Local MongoDB & development data (browser testing)
Use a MongoDB **on your machine** for manual testing, never Atlas or production.

1. **Start a single-node replica set** (any MongoDB ≥ 7 `mongod`; Docker Compose does the same):
   ```bash
   mkdir -p ~/mongo-dev
   mongod --replSet rs0 --port 27017 --bind_ip 127.0.0.1 --dbpath ~/mongo-dev
   # once, in another terminal:
   mongosh --port 27017 --eval "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] })"
   ```
2. **Point the backend at it without editing `.env`**: variables set in the shell take precedence over `backend/.env` (Node `process.loadEnvFile` never overwrites them). In the same terminal you start the API from:
   ```bash
   export MONGODB_URI='mongodb://127.0.0.1:27017/mern_ecommerce_local?replicaSet=rs0'
   # PowerShell: $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/mern_ecommerce_local?replicaSet=rs0'
   ```
   Everything else still comes from `.env`, including `RESEND_API_KEY`. Leave it empty (or use a separate Resend key) if you do not want registration emails sent through your real account.
3. **Seed** (both commands are idempotent and never update or delete existing data):
   ```bash
   npm run seed -w backend                    # system roles + first super admin (SEED_SUPER_ADMIN_* in the shell or .env)
   SEED_DEV_PASSWORD='<a passphrase>' npm run seed:dev -w backend -- --confirm-local-db=mern_ecommerce_local
   ```
   `seed:dev` refuses unless `NODE_ENV=development`, the URI is `mongodb://` (never `+srv`), **every** host is `localhost`/`127.0.0.1`/`::1`, and `--confirm-local-db` repeats the database name. It goes through the admin services (audited as the super admin) and creates:
   - categories (top level with images), a brand, and four active products with variants, images and opening stock: plenty, low (2), sold out, and a one-unit beanie for last-unit and concurrency checks;
   - a draft product that must stay invisible;
   - three shipping methods: standard (৳60, free from ৳3,000), express (৳150), and a GB-only courier (৳2,500); product prices are in taka too (e.g. a ৳1,250 tee).

   With `SEED_DEV_PASSWORD` it also adds verified test accounts on the reserved `.test` domain: `customer.a@example.test` (with a saved GB address), `customer.b@example.test`, `catalog@`, `orders@` and `support@example.test` (one per non-admin system role). Staff sign in at `/admin/login`.
   No Super Admin yet? See "First Super Admin" below (`npm run admin:bootstrap`).
4. `npm run dev`, then follow the manual checklist in [`docs/TESTING_CHECKLIST.md`](docs/TESTING_CHECKLIST.md).

### First Super Admin
`npm run admin:bootstrap` creates the **first** Super Admin interactively, so the password never goes into `.env`, a command line or the shell history. By default it only writes to a **local** database; your own **Atlas** (or other remote) database needs an explicit opt-in (below).

**Atlas / remote database** (the one in `backend/.env`): from `backend/`, in an interactive terminal, without overriding `MONGODB_URI`:
```bash
npm run seed                                              # system roles, if this database has none yet
npm run admin:bootstrap -- --allow-remote --confirm-db=<database name>
```
`--confirm-db` must repeat the database name in `MONGODB_URI` exactly (run it once without, and the refusal names it). Your IP must be allowed in Atlas → Network Access. Then `npm run dev` from the root and sign in at `http://localhost:5173/admin/login`.

**Local database:**

1. Start the local replica set and set `MONGODB_URI` in the shell (steps 1–2 above), then create the system roles once: `npm run seed -w backend`. Without `SEED_SUPER_ADMIN_*` it ends with "No active super admin exists (system roles were seeded)"; that is expected.
2. In an interactive terminal (PowerShell, Windows Terminal, the VS Code terminal; not a pipe), in the same shell:
   ```bash
   npm run admin:bootstrap -w backend -- --confirm-local-db=mern_ecommerce_local
   ```
   Type the name, email and password (hidden, typed twice; same rules as registration: 8–128 characters, not a common password).
3. Start the app from the same shell (`npm run dev`) and sign in at `http://localhost:5173/admin/login`.

It refuses, without changing anything, when: (local mode) `NODE_ENV` is not `development`, `MONGODB_URI` is `mongodb+srv://` (Atlas) or has any host other than `localhost`/`127.0.0.1`/`::1`, or `--confirm-local-db` does not repeat the database name; (remote mode, `--allow-remote`) `NODE_ENV=test`, the URI names no database, or `--confirm-db` does not repeat it; the terminal is not interactive; the `super_admin` role does not exist; **any** Super Admin already exists (active, invited or suspended: invite further staff from `/admin/staff`); or the email already belongs to any account (customers are never promoted, staff are never overwritten or elevated). It creates an active, verified staff account with the `super_admin` role (argon2id hash) and a `staff.seeded` audit entry (`via: bootstrap_script`), and nothing else. It never runs on server start and has no API endpoint. Messages show the database and host names, never the URI credentials. `npm run seed` with `SEED_SUPER_ADMIN_*` remains an alternative.

**System role drift:** `npm run seed` keeps admin edits to system roles, so a database seeded before Phase 7 still gives Support `order:update`. `npm run roles:report -w backend` lists each system role's differences from the current defaults. It is read-only and safe on any database. Correct a role in `/admin/roles` (audited); see `docs/SECURITY.md`.

### Tests
`npm test` runs everything without external services: backend tests use an in-memory MongoDB replica set, a fake Resend client that captures email (no real email is ever sent) and an in-memory fake S3 client (no AWS request; never your `.env`, database, Resend account or `backend/uploads/`).

## Scripts (root)
| Script | Description |
|---|---|
| `npm run dev` | Run backend and frontend in watch mode |
| `npm run dev:backend` / `npm run dev:frontend` | Run one app |
| `npm run build` | Production build of the frontend (the backend needs no build) |
| `npm test` | Run shared, backend and frontend tests |
| `npm run lint` / `npm run format` | Lint (zero warnings) / format the whole repo |
| `npm run check` | Everything CI runs: format check, lint, tests, build |

## Documentation
- [Project requirements](docs/PROJECT_REQUIREMENTS.md)
- [Architecture & ADRs](docs/ARCHITECTURE.md)
- [Database schema](docs/DATABASE_SCHEMA.md)
- [API documentation](docs/API_DOCUMENTATION.md)
- [Security](docs/SECURITY.md)
- [Development roadmap](docs/DEVELOPMENT_ROADMAP.md)
- [Conventions](docs/CONVENTIONS.md)

## Contributing
Branch from `main` (`feat/…`, `fix/…`), use Conventional Commits, keep PRs small, and complete the security checklist in `docs/SECURITY.md` for sensitive changes.

## License
TBD.
