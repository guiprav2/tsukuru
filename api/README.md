# License service

A Netlify project of its own that exchanges license keys for tokens. The editor's side is `helpers/license.js`. It has no packages to install.

- **A license** has a key, a number of seats (devices), and what's known of its buyer. Keys are kept like passwords, as scrypt hashes with a salt each, so a leaked database gives nobody a key. Only the first 4 characters are readable, to find a key by.
- **A token** is a JWT for one device, good for 30 days, signed with ES256. The editor has the public key, so it can check tokens offline.
- **After 30 days**, entering the license key again gives the same device a new token, without another seat.
- **Each time the editor opens**, it asks the service too, which notes when the device was last used. If the service can't be reached, a good token is enough.
- **A lost device** keeps its seat until you release it. That takes 30 days without use, or `--sure`. A device that's only used offline looks unused.

| Request | Gives |
|---|---|
| `POST /v1/activate` with `{ license, device }` | `{ token, expires }`. `device` is a random UUID that the browser keeps |
| `POST /v1/check` with `Authorization: Bearer <token>` | `{ ok, expires }` |

Refusals have `error` and a `message` for the user: `400 request`, `401 token` or `expired`, `403 revoked` or `released`, `404 unknown`, `409 seats`, `503 unavailable`. Netlify answers `429` when one address asks too often.

## Set it up

1. In Cloudflare, copy the account ID, and make an API token with only the permission **Account > D1 > Edit**. Put both in `~/.tsukuru/.env`:

   ```sh
   CLOUDFLARE_ACCOUNT_ID=...
   CLOUDFLARE_API_TOKEN=...
   ```

2. `node api/bin/licenses.mjs setup` makes the signing key and the database, and writes the public key to `helpers/license-config.js`. **Back up `~/.tsukuru/.env`**: with another signing key, every device has to enter its license key again, in an editor with the new public key.
3. Make a second Netlify project with `api` as its base directory, and give it these environment variables from that file: `LICENSE_SIGNING_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `D1_DATABASE_ID`. Deploy it.
4. Put its address in `API` in `helpers/license-config.js`, make yourself a key, and deploy the editor. From then on, keys are checked. Until then, any text works.

## Sell and support

```sh
node api/bin/licenses.mjs make --count 500 --source steam --out keys-steam.txt   # to upload to a store
node api/bin/licenses.mjs make --seats 3 --name "Ana" --email ana@example.com
node api/bin/licenses.mjs find ana@example.com     # with devices, and when each was last used
node api/bin/licenses.mjs release 12               # a lost device
node api/bin/licenses.mjs rekey 7                  # a lost key
node api/bin/licenses.mjs revoke 7                 # a refund
```

A revoked or released device is refused at its next check. One that stays offline works until its token ends.

## Try it here

`node api/bin/dev.mjs` runs the service with SQLite in memory, and prints what to put in `helpers/license-config.js` and a key. `node --test api/tests/*.mjs` tests it all.

## Why Cloudflare D1

Compared in December 2026. It's free up to 5 million rows read and 100,000 written a day, doesn't pause when unused, and can go back to any minute of the last 7 days. An opening of the editor writes a row or two.

- **Turso** archives free databases after 10 days without use, has 1 day of restore, and is being bought by Supabase.
- **Neon**'s free plan has 100 compute hours, about 400 hours awake at the smallest size, which steady use around the clock would exceed.
- **Netlify Database** takes from the same credits that keep the sites online.

Through its REST API, Cloudflare allows 1,200 requests in 5 minutes for the whole account. That's about 4 openings a second. If it ever gets close, move the two handlers to a Cloudflare Worker, which queries D1 directly.
