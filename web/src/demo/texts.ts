import { en, type Texts } from '../i18n/en.ts'
import type { Language } from '../i18n/language.ts'
import { tr } from '../i18n/tr.ts'

/** The studio speaks of a server in a few places. The demo has none. */
export const STUDIO_TEXTS: Record<Language, Texts> = {
  en: {
    ...en,
    noRecent: 'Your beats will be listed here. They are kept in this browser only.',
    states: { ...en.states, QUEUED: 'Waiting for the generator' },
    making: 'Preparing',
    slow: 'This takes longer than usual. With a slow connection, loading Python needs some time.',
    unreachable: {
      title: 'A file of the demo cannot be loaded',
      text: 'Check your connection, then try again. Your settings are kept.',
    },
    unknownProblem: { title: 'That did not work', text: 'Try again, or reload the page.' },
    problems: {
      ...en.problems,
      JOB_NOT_FOUND: {
        title: 'This beat is not in this browser',
        text: 'The demo keeps beats only where they were made. Make a new one, or open one from the recent beats.',
      },
    },
    failures: {
      ...en.failures,
      INVALID_REQUEST: {
        title: 'The generator did not accept this beat',
        text: 'Change the settings, then try again.',
      },
      INTERNAL_ERROR: {
        title: 'Python could not be loaded',
        text: 'Check your connection, then try again. The ready examples work without it.',
      },
    },
  },
  tr: {
    ...tr,
    noRecent: 'Beatlerin burada listelenecek. Yalnızca bu tarayıcıda saklanırlar.',
    states: { ...tr.states, QUEUED: 'Üreticiyi bekliyor' },
    making: 'Hazırlanıyor',
    slow: "Bu, normalden uzun sürüyor. Yavaş bir bağlantıda Python'un yüklenmesi zaman alır.",
    unreachable: {
      title: 'Demonun bir dosyası yüklenemedi',
      text: 'Bağlantına bak, sonra tekrar dene. Ayarların duruyor.',
    },
    unknownProblem: { title: 'Bu olmadı', text: 'Tekrar dene veya sayfayı yenile.' },
    problems: {
      ...tr.problems,
      JOB_NOT_FOUND: {
        title: 'Bu beat bu tarayıcıda yok',
        text: 'Demo, beatleri yalnızca oluşturuldukları yerde saklar. Yeni bir tane oluştur veya son beatlerden birini aç.',
      },
    },
    failures: {
      ...tr.failures,
      INVALID_REQUEST: { title: 'Üretici bu beati kabul etmedi', text: 'Ayarları değiştir, sonra tekrar dene.' },
      INTERNAL_ERROR: {
        title: 'Python yüklenemedi',
        text: 'Bağlantına bak, sonra tekrar dene. Hazır örnekler onsuz da çalışır.',
      },
    },
  },
}

const introduction = {
  title: 'Demo without a server',
  note: 'The Python generator runs in this browser. The full system uses Spring Boot, RabbitMQ and Python workers.',
  source: 'Source code',
  licenses: 'Licenses',
  loading: (percent: number) => `Python is loading, ${percent}%`,
  starting: 'Python is starting',
  ready: 'The generator is ready',
  failed: 'Python could not be loaded',
  examples: 'Ready examples',
  examplesHint: 'Made with the same code when this page was built, not live.',
}

export const INTRODUCTION: Record<Language, typeof introduction> = {
  en: introduction,
  tr: {
    title: 'Sunucusuz demo',
    note: "Python üretici bu tarayıcıda çalışır. Tam sistem Spring Boot, RabbitMQ ve Python worker'ları kullanır.",
    source: 'Kaynak kod',
    licenses: 'Lisanslar',
    loading: (percent) => `Python yükleniyor, %${percent}`,
    starting: 'Python başlıyor',
    ready: 'Üretici hazır',
    failed: 'Python yüklenemedi',
    examples: 'Hazır örnekler',
    examplesHint: 'Aynı kodla, bu sayfa hazırlanırken üretildi, canlı değil.',
  },
}
