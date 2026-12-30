---
name: utilities-weather
description: Current weather and forecasts from Open-Meteo, with attribution, instead of a web search. Not for charts (Charts) or cloud machines (Boxd).
---

# Weather

Weather comes from Open-Meteo over the network. A weather read runs by default; a user rule can still deny it. With a commercial API key connected in OpenCode, the call uses the `customer-` hosts; without one, it uses the public free tier.

Call shapes (`?` is optional): `utilities_weather_geocode({query, country?, count?})`, `utilities_weather_current({location, country?})`, `utilities_weather_daily({location, country?, days?})`, `utilities_weather_hourly({location, country?, hours?})`, `utilities_weather_demand_signal({location, country?, days?})`, `utilities_weather_summary({location, country?, days?})`.

The `utilities.weather` snapshot source returns a current-weather record for a location bound to its `location` scope key
through `weather_snapshot`. If a weather call refuses `NATIVE_FILES_MISSING`, preview the program download with
`utilities_plan_native_install` and commit it with `utilities_native_install`, the `utilities.native.install` action. It
runs under `access: all` (the default), asks under `ask-changes`, and `read-only` refuses it; a user rule or a `deny`
can still stop it.

## When the user declines

If the permission is declined, say that no weather was fetched, and stop. Do not get the weather another way (a web search, another site, or `api.open-meteo.com` through a fetch tool), because that goes around the user's choice. They can allow the call next time, or allow the weather tools in their permissions.

## Pick the place

- A clear name, such as "Lisbon", or coordinates such as `"38.72,-9.14"`, goes straight into `location`. Add `country` (for example `PT`) when it helps.
- **For a name several places share,** such as "Springfield" or "Portland", call `utilities_weather_geocode` first. Show the matches and let the user choose (or say which one you chose and why), then pass its coordinates as `"lat,lon"`. Do not guess and retry.

## Choose the tool

- **Now:** `utilities_weather_current`.
- **Named days** ("this weekend", "Friday"): `utilities_weather_daily`, with `days` large enough to reach the last day asked (today is day 1). Get today's date and weekday from `utilities_time_now` or `utilities_time_calendar` first; do not assume them.
- **The next hours:** `utilities_weather_hourly` with `hours` (48 by default). Use it only for today or tomorrow, not for days ahead.
- **A quick outlook:** `utilities_weather_summary` gives a headline and counts of wet, hot or windy days.
- **Planning** (staffing, events): `utilities_weather_demand_signal` gives daily values with flags such as `rain_likely` and `hot_day`. The flags are fixed thresholds, not predictions.

## Read the result

- Every `time` and date is local to the result's `timezone`, the place's own zone, not UTC.
- Units are in `units`. For rain, give `precipitation_probability_max` (%) and `precipitation_sum` (mm) per day.
- `null` means the reading is unavailable. Say so; do not treat it as zero.
- Credit every answer that uses the data: "Weather data by Open-Meteo.com (CC BY 4.0)".

## Free tier and commercial keys

Without a key, Open-Meteo's public free tier is for non-commercial use only and is rate-limited. Business use, such as a shop's staffing sheet, needs a commercial API key. OpenCode holds the key in its `open-meteo` integration; the plugin reads it and passes it to the `weather-signal` child process in `OPEN_METEO_API_KEY`, never in argv, plugin options, answers or logs, and routes commercial calls to the `customer-` hosts. `utilities_diagnose` shows the tier and key state, with no weather call; answer such questions from it.

## Errors

- `BACKEND_FAILED`, "found no place with that name": check the spelling, add `country`, use `utilities_weather_geocode`, or pass coordinates.
- `BACKEND_FAILED`, "rate limit was reached": tell the user and wait. Do not loop.
- `WEATHER_KEY_REJECTED`: Open-Meteo rejected the connected API key. Tell the user to run `/connect` and choose Open-Meteo to enter a valid key, or `opencode auth logout open-meteo` to use the free tier.

An OpenCode automation can call the weather methods with no model: it runs as the agent of the session it names, under
that session's rules, so a `deny` or an `ask` still applies and an ask is refused when no one is there to answer it.
