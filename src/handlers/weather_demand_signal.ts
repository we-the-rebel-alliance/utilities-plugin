import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import type { Provider } from "../provider/index.js"
import { weatherInputs, weatherOutputs } from "../provider/modules/weather/contracts.js"
import { TEXTS } from "./texts.js"
import { weatherHandler } from "./weather.js"

export function weatherDemandSignal(provider: Provider): MethodHandler {
  return weatherHandler(provider, "weather_demand_signal", TEXTS.weather_demand_signal, weatherInputs.demand_signal, weatherOutputs.demand_signal)
}
