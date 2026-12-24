# Consolidated Connect integration
Apply pending migrations in chronological order in staging only. New migration adds fault-state links and scheduled service alerts using existing programme records (not fresh telemetry). CONNECT_ALERTS_ENABLED remains opt-in. No email/push for Connect categories. Fault state is last reported, not proof of current condition. Late valid records update state but do not notify. AI link pre-fills existing form; no automatic AI request.

Outstanding: geofence event processing, verified severity from separate lamp records, server-side AI telemetry context, signed OTA distribution and hardware testing. No new dashboard.

Staging tests: new/repeated/cleared/reopened faults, delayed clear and older replay, cross-company and branch denial, direct links, due service deduplication, disabled/simulated device exclusion, migration rollback and existing notifications.
