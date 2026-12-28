# Actual schema-2 deck RPC migration candidate (OFF)

`deck-sync-v2-rpc.sql` implements the 4 real RPC names from Miau SDK
36f383a322e05eb00cbe9d164044650dc893f333. Apply only to a disposable database
after the exact-reviewed route delta; no hosted apply, client registration,
gate activation or alteration of the eligibility requirement S256 at /authorize.
There is no second service. New private tables are isolated from victories
and other app backups. Authenticated legacy tokens without a registered
client_id are denied. The gate is empty/OFF and no v1 endpoint/space is
converted; incompatible clients get 409 instead of a lossy fallback.

The actual server derives owner and client from PostgREST JWT context, acquires
an owner transaction advisory lock, then locks route gate, exact registered
allowlist and private registry, OAuth client, exact session and its grant;
rechecks expiry with a fresh clock after lock acquisition. The isolated
NOLOGIN RPC owner receives only explicit column lock privileges on existing
Auth/registry tables; where RLS was confirmed enabled, narrowly role-scoped
SELECT and UPDATE USING policies with false WITH CHECK permit row locks
without permitting updates. No broad application auth-table grants or
membership. Review actual managed RLS and grant-lock/revoke ordering in a
disposable instance of the pinned Auth before activation.

The single unnamed JSON argument preserves the contractual request shape.
Duplicate keys are recursively rejected before jsonb normalization (depth
limited); prove this at the real PostgREST boundary as well as in SQL. Strict
field enums, IDs, shape, UTF-16 limits, decimal strings and bounded sizes,
no cache/preferred-image URLs or secrets accepted. Current schema 2 encodes
Considering separately, preserves two Commander lines, notes, ownership,
manual vs automatic functions, stable IDs and printing/visual preferences.
The server validates metadata shape, never invents/reconciles catalogue
identities; clients must independently prove exact printing/Oracle/art
correspondence before using them. Consent compares generation and epoch, no
creation at disabled initial state. Commits freeze canonical JSONB receipt
payload, enforce exact deck CAS and per-owner line tombstones, retain receipts
and changelog in the same transaction. Never re-use deleted deck/row IDs.
Pull is cursor ordered and byte/page bounded. No transport of derived Tokens.

Safety ceilings: 100 active decks, 500 rows per deck, 512 KiB request/deck
(includes headroom for snapshot wrapper), 50 changes/approximately 1 MiB
per pull, plus 10,000 receipts, 50,000 line identities, 5,000 tombstones per
deck and 32 MiB accumulated logical request+receipt+snapshot bytes per owner.
These extra history ceilings need product review; at the limit the server
returns 409 quota without deleting any data. No pruning or automatic
generation transition. Before lifting quotas or activating hosted use, prove
restore/failover generation/receipt preservation, explicit reconciliation and
a storage/compaction policy compatible with the SDK. Physical DB storage
overhead is not a cost guarantee.

`deck-sync-v2-rpc-test.sql` uses synthetic rows in a fresh disposable PostgreSQL
database named miau_decks_v2_fixture, with the observed Auth/registry column
shapes and real migration functions, NOT a separate model endpoint. It tests
OFF, v1 rejection, consent bootstrap, no-op disabled, create roundtrip
(two commanders/Considering/notes/art), CAS and receipt replay, duplicate
keys, promotion/removal/tombstones, cross-account and wrong app, stale
generation/epoch, reconsent and grant revocation. It was written but not
executed here: runner has no psql/postgres/initdb/docker. Real pinned
GoTrue/PostgREST, duplicate raw HTTP keys, lock concurrency, caller ACLs,
actual RLS and response status serialization remain mandatory gates.
References: https://docs.postgrest.org/en/stable/references/api/functions.html ,
https://docs.postgrest.org/en/v14/references/transactions.html .

The independent `deck-rpc-pg` job in `.github/workflows/decks-oauth-disposable.yml`
runs the actual RPC migration through this fixture in the same PostgreSQL 15
major version used by the existing isolated Auth job, with an unnetworked
disposable container. The Auth job and its strict /authorize assertion are
unchanged. The route-delta fixture is not run by this job: the exact
fingerprinted deployed pre_request/app_allowed/registry baseline is not
reconstructed from a guessed schema. No claim of route runtime validation,
hosted readiness, or a passed CI is implied by adding the job.
