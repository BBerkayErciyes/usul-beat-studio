import type { Page } from '@playwright/test'

type Recorder = Window & { previews: AudioBuffer[]; startedPreviews: number }

/** Keeps every loop that the page renders. Call it before the page is opened. */
export async function recordPreviews(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const previews: AudioBuffer[] = []
    const recorder = window as unknown as Recorder
    recorder.previews = previews
    recorder.startedPreviews = 0
    const render = OfflineAudioContext.prototype.startRendering
    OfflineAudioContext.prototype.startRendering = async function () {
      recorder.startedPreviews++
      const buffer = await render.call(this)
      previews.push(buffer)
      return buffer
    }
  })
}

export function numberOfPreviews(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as Recorder).previews.length)
}

/** Waits until no loop has been started for a moment and none is still being rendered, which can take long on CI. */
export async function settledPreview(page: Page): Promise<void> {
  let last = -1
  for (;;) {
    const { started, finished } = await page.evaluate(() => {
      const { previews, startedPreviews } = window as unknown as Recorder
      return { started: startedPreviews, finished: previews.length }
    })
    if (finished > 0 && finished === started && started === last) return
    last = started
    await page.waitForTimeout(700)
  }
}

/** The largest difference between the last preview and the WAV file of a beat, for each sample. */
export function differenceTo(page: Page, beatId: string): Promise<{ frames: number[]; largest: number }> {
  return page.evaluate(async (id) => {
    const preview = (window as unknown as Recorder).previews.at(-1)!
    const response = await fetch(`/api/v1/jobs/${id}/artifacts/wav`)
    const view = new DataView(await response.arrayBuffer())
    // 24 bit stereo PCM after a header of 44 bytes.
    const frames = (view.byteLength - 44) / 6
    let largest = 0
    for (let side = 0; side < 2; side++) {
      const samples = preview.getChannelData(side)
      for (let i = 0; i < Math.min(frames, samples.length); i++) {
        const at = 44 + i * 6 + side * 3
        const value = (view.getInt16(at + 1, true) * 256 + view.getUint8(at)) / (2 ** 23 - 1)
        largest = Math.max(largest, Math.abs(value - samples[i]))
      }
    }
    return { frames: [preview.length, frames], largest }
  }, beatId)
}

export function lastPreviewPeak(page: Page): Promise<number> {
  return page.evaluate(() =>
    (window as unknown as Recorder).previews
      .at(-1)!
      .getChannelData(0)
      .reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0),
  )
}
