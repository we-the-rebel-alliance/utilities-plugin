import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import * as z from "zod"
import { UtilitiesError, parse } from "../domain/common.js"
import type { Provider } from "../provider/index.js"
import { speechOutputs } from "../provider/modules/speech/contracts.js"
import { timeOutputs } from "../provider/modules/time/contracts.js"
import {
  nativeInstallPreview,
  speechInstallPreview,
  speechSynthesizePreview,
  timerDeletePreview,
  timerSetPreview,
} from "./action-schemas.js"
import { InstallOutputSchema } from "./install-output.js"
import { notify } from "./notify.js"
import { guard } from "./refusal.js"
import { NO_INPUT, outputJson } from "./schema.js"
import { TEXTS } from "./texts.js"

/** What the preview showed: the commit writes only this, never a value the person did not see. */
function planOutput(plan: unknown): unknown {
  if (plan === null || typeof plan !== "object" || !Object.hasOwn(plan, "output")) {
    throw new UtilitiesError("INPUT_INVALID", { message: "The plan carries no output. Next step: Plan the change again." })
  }
  return (plan as { output: unknown }).output
}

/** The commit's answer: the result the preview promised, marked untrusted as the contract's act route reads it. */
const committed = <T extends z.ZodType>(output: T) => z.strictObject({ output, trust: z.literal("untrusted") })

/** `timer_set`: commit a `plan_timer_set` plan, exactly as its preview showed. Pass only the planId. */
export function timerSet(provider: Provider): MethodHandler {
  return {
    description: TEXTS.timer_set,
    input: NO_INPUT,
    output: outputJson(committed(timeOutputs.timer_set)),
    run: guard(async (_input, call) => {
      const preview = parse(timerSetPreview, planOutput(call.plan), "INPUT_INVALID")
      const answer = await provider.invoke("timer_set", {
        name: preview.name,
        deadline: preview.deadline,
        ...(preview.description === undefined ? {} : { description: preview.description }),
        tags: preview.tags,
        replace: preview.replace,
      }, call.signal)
      await notify(call, "utilities.timers", "write")
      return { output: answer, trust: "untrusted" as const }
    }),
  }
}

/** `timer_delete`: commit a `plan_timer_delete` plan, exactly as its preview showed. Pass only the planId. */
export function timerDelete(provider: Provider): MethodHandler {
  return {
    description: TEXTS.timer_delete,
    input: NO_INPUT,
    output: outputJson(committed(timeOutputs.timer_delete)),
    run: guard(async (_input, call) => {
      const preview = parse(timerDeletePreview, planOutput(call.plan), "INPUT_INVALID")
      const answer = await provider.invoke("timer_delete", { name: preview.name }, call.signal)
      await notify(call, "utilities.timers", "write")
      return { output: answer, trust: "untrusted" as const }
    }),
  }
}

/** `speech_synthesize`: commit a `plan_speech_synthesize` plan, exactly as its preview showed. Pass only the planId. */
export function speechSynthesize(provider: Provider): MethodHandler {
  return {
    description: TEXTS.speech_synthesize,
    input: NO_INPUT,
    output: outputJson(committed(speechOutputs.synthesize)),
    run: guard(async (_input, call) => {
      const preview = parse(speechSynthesizePreview, planOutput(call.plan), "INPUT_INVALID")
      const answer = await provider.invoke("speech_synthesize", {
        text: preview.text,
        voice: preview.voice,
        ...(preview.path === undefined ? {} : { path: preview.path }),
      }, call.signal)
      await notify(call, "utilities.speech", "write")
      return { output: answer, trust: "untrusted" as const }
    }),
  }
}

/** `native_install`: commit a `plan_native_install` plan. Pass only the planId. */
export function nativeInstall(provider: Provider): MethodHandler {
  return {
    description: TEXTS.native_install,
    input: NO_INPUT,
    output: outputJson(committed(InstallOutputSchema)),
    run: guard(async (_input, call) => {
      parse(nativeInstallPreview, planOutput(call.plan), "INPUT_INVALID")
      const answer = await provider.installNatives(call.signal)
      await notify(call, "utilities.native", "install")
      return { output: answer, trust: "untrusted" as const }
    }),
  }
}

/** `speech_install`: commit a `plan_speech_install` plan. Pass only the planId. */
export function speechInstall(provider: Provider): MethodHandler {
  return {
    description: TEXTS.speech_install,
    input: NO_INPUT,
    output: outputJson(committed(InstallOutputSchema)),
    run: guard(async (_input, call) => {
      parse(speechInstallPreview, planOutput(call.plan), "INPUT_INVALID")
      const answer = await provider.installSpeech(call.signal)
      await notify(call, "utilities.speech", "install")
      return { output: answer, trust: "untrusted" as const }
    }),
  }
}
