import * as z from "zod"
import { speechInputs, speechOutputs } from "../provider/modules/speech/contracts.js"
import { timeInputs, timeOutputs } from "../provider/modules/time/contracts.js"
import { InstallOutputSchema } from "./install-output.js"

/**
 * The preview and commit answers behind the five declared actions. A preview writes nothing and answers what the
 * commit will write; the commit answers the same shape with the result. One action's `output` is the union of its
 * preview and commit answers, so a consumer checks both against the one schema the manifest declares.
 */

/** `utilities.timer.set`: the timer the person is about to write. */
export const timerSetPreview = timeInputs.timer_set
export const timerSetActionOutput = z.union([timerSetPreview, timeOutputs.timer_set])

/** `utilities.timer.delete`: the timer the person is about to delete. */
export const timerDeletePreview = z.strictObject({ name: timeInputs.timer_delete.shape.name })
export const timerDeleteActionOutput = z.union([timerDeletePreview, timeOutputs.timer_delete])

/** `utilities.speech.synthesize`: the text and voice the person is about to speak, and the file it writes. */
export const speechSynthesizePreview = z.strictObject({
  text: speechInputs.synthesize.shape.text,
  voice: speechOutputs.synthesize.shape.voice,
  path: speechInputs.synthesize.shape.path,
})
export const speechSynthesizeActionOutput = z.union([speechSynthesizePreview, speechOutputs.synthesize])

/** `utilities.native.install`: the platform and the programs the person is about to download. */
export const nativeInstallPreview = z.strictObject({
  platform: z.string().max(64),
  modules: z.array(z.string().max(64)).min(1).max(8),
})
export const nativeInstallActionOutput = z.union([nativeInstallPreview, InstallOutputSchema])

/** `utilities.speech.install`: the platform and the speech files the person is about to download. */
export const speechInstallPreview = z.strictObject({
  platform: z.string().max(64),
  assets: z.array(z.strictObject({
    role: z.string().max(32),
    name: z.string().max(256),
    state: z.string().max(32),
  })).max(16),
})
export const speechInstallActionOutput = z.union([speechInstallPreview, InstallOutputSchema])

/** One declared action: its manifest id, the two methods and the schemas both are checked against. */
export interface ActionSchema {
  readonly id: string
  readonly effect: "local"
  readonly preview: string
  readonly commit: string
  readonly input: z.ZodType
  readonly output: z.ZodType
}

export const ACTIONS: readonly ActionSchema[] = [
  { id: "utilities.timer.set", effect: "local", preview: "plan_timer_set", commit: "timer_set", input: timeInputs.timer_set, output: timerSetActionOutput },
  { id: "utilities.timer.delete", effect: "local", preview: "plan_timer_delete", commit: "timer_delete", input: timeInputs.timer_delete, output: timerDeleteActionOutput },
  { id: "utilities.speech.synthesize", effect: "local", preview: "plan_speech_synthesize", commit: "speech_synthesize", input: speechInputs.synthesize, output: speechSynthesizeActionOutput },
  { id: "utilities.native.install", effect: "local", preview: "plan_native_install", commit: "native_install", input: z.strictObject({}), output: nativeInstallActionOutput },
  { id: "utilities.speech.install", effect: "local", preview: "plan_speech_install", commit: "speech_install", input: z.strictObject({}), output: speechInstallActionOutput },
]
