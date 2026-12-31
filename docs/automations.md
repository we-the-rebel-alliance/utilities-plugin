# Automations

Utilities declares no events source (its three sources are snapshots), so it has nothing to poll on a cadence. Its scheduled work is already an OpenCode
automation: the person (or an agent) sets a timer with `tools.utilities.plan_timer_set` and commits it with
`tools.utilities.timer_set`, and a later automation calls `tools.utilities.timer_check` to see which timers are due.
Timers never alert by themselves.

## The timer recipe

1. Preview it: `tools.utilities.plan_timer_set({ name, deadline, description?, tags?, replace? })`, where `deadline` is a
   date-time with `Z` or an offset. `tools.utilities.time_convert` gives the offset for a local time, and
   `tools.utilities.time_now` gives this machine's zone. Show the preview to the person, then commit with
   `tools.utilities.timer_set({ planId })`.
2. Check it on a cadence with an OpenCode automation, for example every hour:
   `tools.utilities.timer_check({ limit: 20 })`. The answer lists the due and overdue timers with their remaining time;
   an automation that should notify someone reads it and does so.
3. Remove it when it is done: `tools.utilities.plan_timer_delete({ name })` previews it, then
   `tools.utilities.timer_delete({ planId })` commits it. Deletion is irreversible and cannot be undone; read the
   timer with `tools.utilities.timer_get` first if its values are needed to set it again.

A timer is a stored deadline, not a live countdown or an alert. `timer_check` reports what is due or overdue when the
automation runs; the timer itself never notifies anyone.

## The bus

A write emits `rpc.utilities.changed` with `{ capability, account, reason }`:

| Change | Emitted after |
|---|---|
| timer writes | `timer_set`, `timer_delete` |
| speech writes and installs | `speech_synthesize`, `speech_install` |
| native installs | `native_install` |

The event is a nudge: an app re-reads `timer_list` or `diagnose` through RPC; it never treats the event as content.

## Weather

Weather calls are reads with no cursor. An automation that wants a daily forecast calls
`tools.utilities.weather_daily` itself on the public non-commercial free tier, and the provider's own cache (30 minutes
for forecasts, 30 days for places) reduces repeated calls. With an Open-Meteo commercial key connected, the
call uses that subscription instead.
