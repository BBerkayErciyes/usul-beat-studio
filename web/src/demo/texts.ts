import { en, type Texts } from '../i18n/en.ts'
import type { Language } from '../i18n/language.ts'
import { tr } from '../i18n/tr.ts'

/** The studio speaks of a server in a few places. The demo has none. */
export const STUDIO_TEXTS: Record<Language, Texts> = {
  en: {
    ...en,
    saveHint: 'Kept with its sound in this browser until you delete it or clear the data of this site. A download is the safer copy.',
    historyHint: 'What you made before. The settings are kept in this browser only. Opening one makes it again.',
    states: { ...en.states, QUEUED: 'Waiting for the generator', GENERATING: 'Writing and rendering the song' },
    making: 'Preparing',
    slow: 'This takes longer than usual. A song of two minutes can take some minutes in a browser.',
    unreachable: {
      title: 'A file of the demo cannot be loaded',
      text: 'Check your connection, then try again. Your settings are kept.',
    },
    unknownProblem: { title: 'That did not work', text: 'Try again, or reload the page.' },
    problems: {
      ...en.problems,
      JOB_NOT_FOUND: {
        title: 'This song is not in this browser',
        text: 'The demo knows songs only where they were made. Make a new one, or open one from the history.',
      },
    },
    failures: {
      ...en.failures,
      INTERNAL_ERROR: { title: 'Python could not be loaded', text: 'Check your connection, then try again.' },
    },
  },
  tr: {
    ...tr,
    saveHint: 'Sen silene veya bu sitenin verilerini temizleyene kadar sesiyle birlikte bu tarayıcıda kalır. İndirmek daha güvenli bir kopyadır.',
    historyHint: 'Daha önce yaptıkların. Ayarları yalnızca bu tarayıcıda saklanır. Birini açınca yeniden yapılır.',
    states: { ...tr.states, QUEUED: 'Üreticiyi bekliyor', GENERATING: 'Şarkı yazılıp seslendiriliyor' },
    making: 'Hazırlanıyor',
    slow: 'Bu, normalden uzun sürüyor. İki dakikalık bir şarkı tarayıcıda birkaç dakika sürebilir.',
    unreachable: {
      title: 'Demonun bir dosyası yüklenemedi',
      text: 'Bağlantına bak, sonra tekrar dene. Ayarların duruyor.',
    },
    unknownProblem: { title: 'Bu olmadı', text: 'Tekrar dene veya sayfayı yenile.' },
    problems: {
      ...tr.problems,
      JOB_NOT_FOUND: {
        title: 'Bu şarkı bu tarayıcıda yok',
        text: 'Demo, şarkıları yalnızca yapıldıkları yerde bilir. Yeni bir tane yap veya geçmişten birini aç.',
      },
    },
    failures: {
      ...tr.failures,
      INTERNAL_ERROR: { title: 'Python yüklenemedi', text: 'Bağlantına bak, sonra tekrar dene.' },
    },
  },
}

const introduction = {
  title: 'Demo without a server',
  note: 'The Python generator and renderer run in this browser. It makes loops and songs of two minutes, without stems. The full system also makes longer songs.',
  source: 'Source code',
  licenses: 'Licenses',
  loading: (percent: number) => `Python is loading, ${percent}%`,
  starting: 'Python is starting',
  ready: 'The generator is ready',
  failed: 'Python could not be loaded',
}

export const INTRODUCTION: Record<Language, typeof introduction> = {
  en: introduction,
  tr: {
    title: 'Sunucusuz demo',
    note: 'Python üretici ve ses motoru bu tarayıcıda çalışır. Loop ve iki dakikalık şarkı yapar, stem vermez. Tam sistem daha uzun şarkılar da yapar.',
    source: 'Kaynak kod',
    licenses: 'Lisanslar',
    loading: (percent) => `Python yükleniyor, %${percent}`,
    starting: 'Python başlıyor',
    ready: 'Üretici hazır',
    failed: 'Python yüklenemedi',
  },
}
