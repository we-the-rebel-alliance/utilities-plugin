import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import type * as z from "zod"
import { UtilitiesError } from "../domain/common.js"
import type { Provider } from "../provider/index.js"
import { guard } from "./refusal.js"
import { inputJson, outputJson } from "./schema.js"

type WeatherMethod = "weather_geocode" | "weather_current" | "weather_daily" | "weather_hourly" | "weather_demand_signal" | "weather_summary"

/** One weather read: invoke the provider, settle the key status, and record a key rejection. */
export function weatherHandler(provider: Provider, tool: WeatherMethod, description: string, input: z.ZodType, output: z.ZodType): MethodHandler {
  return {
    description,
    input: inputJson(input),
    output: outputJson(output),
    run: guard(async (raw, call) => {
      try {
        const answer = await provider.invoke(tool, raw, call.signal)
        await provider.settleWeather(false)
        return answer
      } catch (error) {
        if (error instanceof UtilitiesError && error.code === "WEATHER_KEY_REJECTED") await provider.settleWeather(true)
        throw error
      }
    }),
  }
}
