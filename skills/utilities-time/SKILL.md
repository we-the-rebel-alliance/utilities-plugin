---
name: utilities-time
description: Exact times, time zones, dates, holidays, working days and project timers from offline tools, instead of counting yourself, the shell's date or a web search. Not for weather (utilities-weather). Not for charts (Charts) or cloud machines (Boxd).
---

# Time, dates and timers

Use the Utilities time tools below whenever a date or time matters. Mental arithmetic and the shell's `date` get daylight saving, holidays and weekday counts wrong.

Call shapes (`?` is optional): `utilities_diagnose({})`, `utilities_time_now({timezones?, format?})`, `utilities_time_zones({region?})`, `utilities_time_zone_info({timezone})`, `utilities_time_convert({datetime, from_timezone, to_timezone})`, `utilities_time_calendar({date})`, `utilities_time_add({date, operation, amount, unit})`, `utilities_time_between({from, to})`, `utilities_time_format({input, output_format})`, `utilities_time_holidays({mode: "check", date, country, region?} | {mode: "list", year, country, region?})`, `utilities_time_business_days({mode: "between", from, to, country?, region?} | {mode: "next" | "prev", date, country?, region?})`, `utilities_plan_timer_set({name, deadline, description?, tags?, replace?})` then `utilities_timer_set({planId})`, `utilities_timer_get({name})`, `utilities_timer_list({tag?, offset?, limit?})`, `utilities_timer_check({offset?, limit?})`, `utilities_plan_timer_delete({name})` then `utilities_timer_delete({planId})`, `utilities_plan_native_install({})` then `utilities_native_install({planId})`.

## Times and zones

- **Now:** `utilities_time_now` with `timezones: ["Asia/Tokyo"]`. It defaults to UTC, so pass the zones the user means. Its `machine_timezone` is this machine's zone: use it for "here" or "my time", unless the user is elsewhere. It also gives today's date, so do not assume the year.
- **Converting:** `utilities_time_convert` with the local `datetime` and both zones. At a daylight-saving change it never guesses, and neither should you:
  - `TIME_AMBIGUOUS`: the local time happens twice, and the error gives both offsets. Give the user both results, or ask which one they mean, then call again with that offset on the `datetime`, such as `2026-10-25T01:30:00+01:00`.
  - `TIME_NONEXISTENT`: the clocks skip that time. Say so, and suggest a time outside the change.
  - `TIME_OFFSET_MISMATCH`: the offset is not the zone's at that moment. Drop it, or use the zone's own.
- **Zone names:** `utilities_time_zones` with a `region` such as `Europe`; `utilities_time_zone_info` for offsets and the next change.

## Dates

`utilities_time_calendar` (weekday, ISO week, quarter), `utilities_time_add` ("90 days from today"; month steps clamp to the month's end), `utilities_time_between`, `utilities_time_format` (`epoch` is a Unix timestamp).

A date-time without `Z` or an offset is read as UTC. For "3 pm my time", add the user's offset first (`utilities_time_convert` gives it), or the result is hours off.

## Holidays and working days

- `utilities_time_holidays`: `{mode: "check", date, country}` or `{mode: "list", year, country}`.
- `utilities_time_business_days`: `{mode: "between", from, to, country}` counts working days, both dates included. `{mode: "next" | "prev", date, country}` finds the nearest one. Weekends are Saturday and Sunday. With `country`, it also skips that country's nationwide holidays.
- **Coverage is 2000 to 2030.** Outside it, the call fails with `INPUT_INVALID` or `HOLIDAY_COVERAGE`. Say the data cannot check that year. Do not shift to another year. Label anything you add from memory as general knowledge, not a checked result.

**The UK (`GB`) needs `region`.** Easter Monday and the August bank holiday are regional (England, Wales, Northern Ireland), as are Scotland's own days, so a count with only `country: "GB"` treats them as working days. That is wrong for every nation.

- Pass `region` (`England`, `Wales`, `Scotland` or `Northern Ireland`).
- If you do not know the nation, ask, or give one figure per nation (one call each) and name the holiday that differs.
- If a result's `regional_holidays_not_skipped` is not empty, say which days it holds.

Example: working days in April 2026 for a London team means `{mode: "between", from: "2026-04-01", to: "2026-04-30", country: "GB", region: "England"}`. Without `region`, Easter Monday (6 April) would count as a working day.

## Timers

Timers belong to the current project and never alert on their own: they are checked, not pushed. They are the
`utilities.timer.set` and `utilities.timer.delete` actions, and the `utilities.timers` snapshot source reads a table of
them through `timers_snapshot`. A timer stores a deadline record, not a live countdown or an alert; `utilities_timer_check`
lists what is due or overdue at the moment you call it.

1. `utilities_plan_timer_set` with a `name` and a `deadline` that has `Z` or an offset, such as `2026-11-02T09:00:00+01:00`. Relative durations such as "5 minutes" are not a deadline and are refused; turn the request into an absolute date-time first. For "9 tomorrow", take the date from `utilities_time_now` and the offset of the user's zone (`machine_timezone`, unless they said another) from `utilities_time_convert`. Show the preview to the user, then commit with `utilities_timer_set`, passing only the `planId` the preview answered. It runs under `access: all` (the default), asks under `ask-changes`, and `read-only` refuses it; a user rule or a `deny` can still stop it. A timer does not wake an agent: check it with `utilities_timer_check`.
2. `TIMER_EXISTS`: ask the user before you plan it again with `replace: true`, or choose another name.
3. `utilities_timer_check` shows what is due or overdue. Call it when the user asks about reminders, and say that the timer itself does not notify. `utilities_timer_get` and `utilities_timer_list` (optionally by `tag`) read them; `utilities_plan_timer_delete` previews a deletion and `utilities_timer_delete` commits it with the `planId`. Deleting is a `delete` action and is irreversible: the record, description and tags are not kept and there is no undo, so read the timer first if the user may need its values to recreate it with `utilities_plan_timer_set`. It runs under `access: all` (the default), asks under `ask-changes`, and `read-only` refuses it; a user rule or a `deny` can still stop it.
4. If the timer state is unknown (`TIMER_STATE_UNKNOWN`), read the timer before you retry.

If a time or timer call refuses `NATIVE_FILES_MISSING`, preview the program download with `utilities_plan_native_install`
and commit it with `utilities_native_install`, the `utilities.native.install` action. It runs under `access: all` (the
default), asks under `ask-changes`, and `read-only` refuses it; a user rule or a `deny` can still stop it.

For an alert that fires by itself, suggest OpenCode's automations (`automation_*` tools), which need `"experimental": { "automations": true }` in `opencode.json`.

An OpenCode automation can call the read tools (and a timer write, when its rules allow it) with no model. The call runs as the agent of the session the automation names, under that session's rules, so a `deny` or an `ask` still applies; an ask is refused when no one is there to answer it.
