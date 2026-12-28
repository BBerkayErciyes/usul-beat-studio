import { expect, type Page } from '@playwright/test'

type Speakers = Window & { loudest: () => number }

/**
 * Measures what the page sends to the speakers, and then mutes it, so that a test makes no noise. This shows that the
 * audio engine of the browser produces the loop. It cannot show that a person would hear it: the device, its volume,
 * the silent switch of an iPhone and the rules of autoplay are not part of a headless browser. Call it before the page
 * is opened.
 */
export async function listenToSpeakers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const meters: AnalyserNode[] = []
    const inputs = new WeakMap<BaseAudioContext, AnalyserNode>()
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => AudioNode
    AudioNode.prototype.connect = function (this: AudioNode, target: unknown, ...rest: unknown[]) {
      if (!(this.context instanceof AudioContext) || target !== this.context.destination) {
        return connect.call(this, target, ...rest)
      }
      let meter = inputs.get(this.context)
      if (!meter) {
        meter = this.context.createAnalyser()
        const mute = this.context.createGain()
        mute.gain.value = 0
        connect.call(meter, mute)
        connect.call(mute, this.context.destination)
        inputs.set(this.context, meter)
        meters.push(meter)
      }
      connect.call(this, meter)
      return target
    } as AudioNode['connect']
    ;(window as unknown as Speakers).loudest = () =>
      Math.max(
        0,
        ...meters.map((meter) => {
          const samples = new Float32Array(meter.fftSize)
          meter.getFloatTimeDomainData(samples)
          return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0)
        }),
      )
  })
}

/** The loop plays: the line on the grid moves and a signal goes to the speakers. */
export async function expectPlaying(page: Page): Promise<void> {
  const line = page.locator('[data-playhead][data-on]').first()
  await expect(line).toBeAttached()
  const place = await line.getAttribute('style')
  await expect.poll(() => line.getAttribute('style')).not.toBe(place)
  await expect.poll(() => page.evaluate(() => (window as unknown as Speakers).loudest())).toBeGreaterThan(0.01)
}
