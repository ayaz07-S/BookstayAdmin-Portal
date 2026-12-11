# Bookstay Partners

Private Next.js portal for Bookstay administrators and invited property owners. The Cloudflare Worker is named `bookstay-partners`. This checkout is in `I:\Playground\Bookstays Admin-Portal`. The guest integration lives in the separate StayVilla checkout.

## Local setup

For local UI testing before connecting Supabase, set `BOOKSTAY_TEST_LOGIN=1` and a random `BOOKSTAY_TEST_SESSION_KEY` of at least 32 characters. Sign in as `admin` with `admin@admin` for the administrator view, or as `soulstone` with `soulstone@soulstone` for the Soulstone Villa owner view. Both accounts use read-only sample records and are disabled whenever any Supabase credential is present. For the hosted test login, set `BOOKSTAY_TEST_SESSION_KEY` as a Worker secret. Set `BOOKSTAY_TEST_LOGIN=0` to explicitly turn off test access.

1. Use Node 22 or newer and run `npm ci`.
2. Copy `.env.example` to `.env.local` and fill in the Supabase URL, publishable key and portal origin. Set the service-role key only on the portal server. It is required for owner invitations.
3. Apply the migrations in order to the Supabase project shared by the portal and the guest site. Existing guest migrations remain in StayVilla.
4. Configure SMTP and add `<portal-origin>/auth/confirm` to the shared project's Auth redirect allowlist. Configure invitation and password recovery messages to link to these respective URLs.

   - `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite`
   - `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`

   Review any other clients using the shared recovery template before changing it. Guest phone OTP signup is managed separately from the portal's invitation-only account roster.
5. Run `node --env-file=.env.local scripts/bootstrap.mjs admin@example.com` with the named administrator's email. Run `npm run dev` to open the portal.

## Preview deployment

Apply `supabase/preview.sql` only in the preview Supabase project. Point both preview applications to that same project. Provision the preview administrator and two owners with `node --env-file=.env.local scripts/bootstrap.mjs <admin-email> <soulstone-owner-email> <hotel-owner-email>`. Open each invitation and set a password. The two owners are assigned to Soulstone and the test hotel respectively.

Set the Worker runtime secrets `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `PORTAL_ORIGIN` through Wrangler, then deploy with `npm run deploy`. The portal is gated by Supabase Auth. Apply Cloudflare Access to restrict access to the guest preview when using test inventory. [Cloudflare OpenNext deployment guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/)

In the StayVilla preview build, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the preview project, and set `BOOKSTAY_SHARED_INVENTORY=1` to enable the published catalog and request checkout. The shared checkout creates a pending online reservation and returns its reference. Bookstay confirms it and handles payment separately. Pending reservations hold inventory until the administrator confirms or cancels them.

Verify the following using separate browser profiles.

- Each owner has one assignment and their own totals. Exercise cross-property reservation queries, writes, and uploads with the other owner's session.
- A guest can see published listings and available quantities. Publish a draft and then change a price or block a night while checking dates from a second browser.
- Request the last hotel room as an owner and as a guest at the same time. Repeat a request with the same ID and verify its reference and inventory.
- Verify walk-in creation, cancellation, online confirmation by the administrator and owner check-in and check-out.
- Review Soulstone's Friday, Saturday, Sunday and holiday rates, including the meal add-on for a mixed stay and included meals on 31 December.

## Booking reconciliation and cutover

The production migrations seed Soulstone as a draft and leave online reservations disabled at the database. The guest build also has its own opt-in flag. Keep both gates closed until reconciliation is complete.

1. In each browser profile used for real Bookstay operations, inspect the StayVilla origin's storage. Preserve relevant entries from `bookstay-bookings` and `bookstay-booking-*` in restricted storage. Compare them to actual reservation confirmations and payment records held by Bookstay. Verify date ranges, guest counts, contact information, status and quoted totals. The existing `guest_bookings` data and simulated checkout cannot establish that a booking or payment is genuine.
2. Deduplicate the verified records by reference across browser profiles. Prepare a restricted JSON array for `node --env-file=.env.local scripts/import-reviewed.mjs <file>`. Keep the file outside the repository or under the ignored `private-data/` folder. The import retains each reference and the reviewed booking total. Repeat the same input safely after correcting an inventory conflict. Keep supporting booking and payment records with Bookstay.
3. Freeze manual changes briefly and repeat the comparison for bookings received during the reconciliation window. Check that current and future inventory reflects every genuine active reservation.
4. Publish Soulstone in the portal. Enable online requests using `update partners_private.settings set online_reservations = true where singleton;` in the production database. Deploy StayVilla with `BOOKSTAY_SHARED_INVENTORY=1` and verify that the guest website creates a pending reservation and the administrator can confirm it. Disable the database gate and redeploy the guest site without the feature flag if checkout needs to be reverted. In-flight reservations already recorded in Supabase remain available to Bookstay.
5. Once the portal is live, set `BOOKSTAY_PARTNERS_URL` to its HTTPS origin in the guest build to redirect the legacy admin routes.

Each reviewed row includes `reference`, `property` (listing slug), `source` (`online`, `phone`, or `walk-in`), `status` (`pending`, `confirmed`, `arrived`, `departed`, or `cancelled`), `check_in` and `check_out` (ISO dates), `guest_name`, `guest_phone`, `guests`, `rooms` (object from room type UUID to quantity), `stay_total`, and `meal_total` (whole rupees). Optional fields are `meal` and `meal_included_nights`. Set `actor` to the verified guest Auth UUID when an online booking belongs in that guest's history, or the importing administrator's Auth UUID otherwise.

## Verification commands

`npm run typecheck`, `npm run test:db`, and `npm run build`. The database tests run the migration and preview fixture on local PostgreSQL via PGlite, with stubs for Supabase roles, Auth and Storage. Hosted Supabase verification covers email delivery, real Storage endpoints and concurrent requests.
