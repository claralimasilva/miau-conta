# Additive deck OAuth route guard (candidate, OFF)

Read-only schema/DDL metadata from the existing Conta Miau project established
the current registry and the global pre_request/app_allowed functions.
The global hook denies unknown OAuth routes, with separate app routes for
Miauboxd, Miauyomi, Miau Treino and Miaugic. The registry currently permits
Miaugic's existing exact client and the prior apps; it does not yet admit
the two unregistered desktop clients. No registry rows or secrets were read.

`deck-sync-v2-route.sql` is a **proposed migration**, not a synthetic endpoint.
It checks the three exact deployed definition fingerprints and adds only
four POST RPC routes from the SDK schema 2 contract, before the global legacy
token bypass, without replacing unrelated routes or changing their ACL.
The transaction aborts if the global hook, app guard or registry CHECK has
drifted. A private route gate starts false, and private allowed-client rows
start empty. The early route check delegates existing live-session grant
checks to app_allowed, with a separate NOLOGIN reader role and RLS.
It is not a substitute for independent session/grant locks, consent and CAS
inside the actual RPCs; those are not installed or claimed by this delta.
The public legacy behavior for all paths except the new deck endpoints is
unchanged. No app client IDs are registered/enabled, and no existing registry
CHECK is relaxed. Chromium/Obsidian app labels in the private list are reserved
candidate labels, not confirmed hosted registrations. Only after actual
client IDs/callbacks and S256 authorize rejection are proven may the exact
registry CHECK be extended with those specific IDs (never wildcard).

The SQL test `deck-sync-v2-route-test.sql` is for a disposable database with
the exact reviewed account route/registry metadata baseline; the metadata
fingerprints intentionally reject a synthetic guessed hook. It verifies the
gate and client list start OFF, private ACL, 12 denied route/method pairs
including legacy token path and unchanged unrelated legacy fallback.
No hosted SQL applied, no fixture data consulted, no CI run.

The actual server RPC migration remains a separate bounded implementation
against the SDK v2 contract in this same review, with per-owner/version
locks, idempotent receipts and tombstones; before activation all real
route/ACL tests and OAuth upstream gate must pass. Do not enable this delta
before that review; the current static Conta Miau portal has no migration
runner or verified server deployment for these RPCs.
