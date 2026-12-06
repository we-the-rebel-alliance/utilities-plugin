import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import * as z from "zod"
import type { Provider } from "../provider/index.js"
import { speechInputs } from "../provider/modules/speech/contracts.js"
import { timeInputs } from "../provider/modules/time/contracts.js"
import {
  nativeInstallPreview,
  speechInstallPreview,
  speechSynthesizePreview,
  timerDeletePreview,
  timerSetPreview,
} from "./action-schemas.js"
import { guard } from "./refusal.js"
import { actionInput, outputJson } from "./schema.js"
import { TEXTS } from "./texts.js"

/** A planning read's answer: the method that commits it, what the preview shows, and the changes it names. */
function preview(method: string, output: unknown, changes: readonly string[]) {
  return { method, output, changes, trust: "untrusted" as const }
}

/** `plan_timer_set`: the timer a person is about to create or replace. It writes nothing. */
export function planTimerSet(_provider: Provider): MethodHandler {
  return {
    description: TEXTS.plan_timer_set,
    input: actionInput(timeInputs.timer_set),
    output: outputJson(timerSetPreview),
    run: guard(async (input) => {
      const name = String(input["name"])
      const output = {
        ...input,
        tags: Array.isArray(input["tags"]) ? input["tags"] : [],
        replace: input["replace"] === true,
      }
      return preview("timer_set", output, [output.replace ? `Replace timer ${name}` : `Create timer ${name}`])
    }),
  }
}

/** `plan_timer_delete`: the timer a person is about to delete. It writes nothing. */
export function planTimerDelete(_provider: Provider): MethodHandler {
  return {
    description: TEXTS.plan_timer_delete,
    input: actionInput(timeInputs.timer_delete),
    output: outputJson(timerDeletePreview),
    run: guard(async (input) => {
      const name = String(input["name"])
      return preview("timer_delete", { name }, [`Delete timer ${name}`])
    }),
  }
}

/** `plan_speech_synthesize`: the text and voice a person is about to speak, and where the WAV will go. It writes nothing. */
export function planSpeechSynthesize(_provider: Provider): MethodHandler {
  return {
    description: TEXTS.plan_speech_synthesize,
    input: actionInput(speechInputs.synthesize),
    output: outputJson(speechSynthesizePreview),
    run: guard(async (input) => {
      const text = String(input["text"])
      const voice = typeof input["voice"] === "string" ? input["voice"] : "Luna"
      const path = typeof input["path"] === "string" ? input["path"] : undefined
      return preview("speech_synthesize", { text, voice, ...(path === undefined ? {} : { path }) }, [path === undefined ? "Write a WAV file in the plugin's speech folder" : `Write ${path}`])
    }),
  }
}

/** `plan_native_install`: the platforms and programs a person is about to download. It writes nothing. */
export function planNativeInstall(provider: Provider): MethodHandler {
  return {
    description: TEXTS.plan_native_install,
    input: actionInput(z.strictObject({})),
    output: outputJson(nativeInstallPreview),
    run: guard(async (_input, call) => {
      const status = await provider.runtimeStatus(call.signal)
      return preview("native_install", { platform: status.platform.target, modules: ["time-keep", "weather-signal"] }, ["Download time-keep and weather-signal for this platform"])
    }),
  }
}

/** `plan_speech_install`: the speech files a person is about to download, and what this machine has. It writes nothing. */
export function planSpeechInstall(provider: Provider): MethodHandler {
  return {
    description: TEXTS.plan_speech_install,
    input: actionInput(z.strictObject({})),
    output: outputJson(speechInstallPreview),
    run: guard(async (_input, call) => {
      const status = await provider.runtimeStatus(call.signal)
      const assets = status.speech.assets.map(asset => ({ role: asset.role, name: asset.name, state: asset.state }))
      return preview("speech_install", { platform: status.platform.target, assets }, ["Download the speech engine and its models for this platform"])
    }),
  }
}
