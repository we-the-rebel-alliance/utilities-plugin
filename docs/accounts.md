# Accounts

Utilities signs in to nothing, so it has no accounts: `capabilities.accounts` is absent, every method is
`accounts: "none"`, no method takes an `account` field, and `status` reports an empty account list. There is no
`accounts` option and no `probe` method.

The one optional credential is an **OpenCode integration**, not an account:

| Integration | Holds | Signed in with |
|---|---|---|
| `open-meteo` | an Open-Meteo commercial API key | `/connect`, or `opencode auth login open-meteo` |

OpenCode keeps the key. When one is connected, the plugin passes it to the `weather-signal` program in
`OPEN_METEO_API_KEY` and calls Open-Meteo's `customer-` hosts. Without a key the public free tier is used, which is for
non-commercial use only and is rate-limited. When Open-Meteo rejects the key, the call refuses with
`WEATHER_KEY_REJECTED` and `diagnose` reports `weather.key: "rejected"`. To return to the free tier, remove the key with
`opencode auth logout open-meteo`.

## Picking an account in a call

There is none to pick: no method takes `account`, and one passed to a method is refused with `INPUT_INVALID`. The
bus `changed` event carries the contract's `default` alias, because a method with no account runs as it.
