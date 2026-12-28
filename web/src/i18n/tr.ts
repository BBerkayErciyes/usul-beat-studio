import type { Texts } from './en.ts'

export const tr: Texts = {
  title: 'Usul beat studio',
  language: 'Dil',
  loading: 'Yükleniyor',
  tryAgain: 'Tekrar dene',

  rhythms: {
    'roman-9-8-2223': { title: 'Roman 9/8', detail: 'İki dümlü biçim' },
    'darbuka-4-4-maqsum': { title: 'Darbuka 4/4', detail: 'Maksum (düyek), davullarla' },
  },
  strokes: {
    dum: 'Düm',
    tek: 'Tek',
    ka: 'Ka',
    kick: 'Kick',
    snare: 'Trampet',
    clap: 'Clap',
    closed_hat: 'Hat',
    open_hat: 'Açık hat',
  },
  kit: 'Darbuka',
  drums: 'Davul',
  drumSources: { trap: 'Trap', learned: 'Öğrenilmiş (deneysel)' },
  drumStyle: 'Öğrenilmiş davulun tarzı',
  drumStyles: { rock: 'Rock', funk: 'Funk', hiphop: 'Hip-hop' },
  drumAttribution: 'Model, Google Groove MIDI Dataset (CC BY 4.0) ile eğitildi',
  /** By the ids of sound/catalog.yaml. */
  kits: {
    'darbuka-dry': 'Kuru darbuka',
    'darbuka-deep': 'Derin darbuka',
    'synth-metal': 'Elektronik',
    'synth-basic': 'Önceki ses',
  },
  notReviewed: 'Bu kalıbı henüz bir müzisyen incelemedi. Yayımlanmış kaynaklara dayanıyor.',

  empty: 'Ayarları seç ve bir beat oluştur. Her vuruş çalındığı yerde görünür.',
  places: {
    dum: 'derinin ortasında',
    tek: 'kenarda',
    ka: 'kenarda, daha hafif, diğer elle',
  },
  drum: (meter, grouping) => `${meter} bir ölçü, ${grouping} diye sayılır`,

  settings: 'Ayarlar',
  nextBeat: 'Sıradaki beatin ayarları',
  otherRhythmOpen: (rhythm) =>
    `Açık olan beat hâlâ ${rhythm}. Bu seçim sıradaki beat için, duymak için yeni bir beat oluştur.`,
  rhythm: 'Ritim',
  tempo: 'Tempo',
  tempoUnit: 'Sayılan nota',
  amounts: (density, variation, groove) =>
    `yoğunluk ${density.toFixed(2)}, çeşitlilik ${variation.toFixed(2)}, groove ${groove.toFixed(2)}`,
  perMinute: { quarter: 'dörtlük / dakika', eighth: 'sekizlik / dakika' },
  units: { quarter: 'Dörtlük', eighth: 'Sekizlik' },
  range: (min, max) => `${min} ile ${max} arası`,
  tempoInvalid: (min, max) => `${min} ile ${max} arasında bir tam sayı gir.`,
  density: 'Yoğunluk',
  densityHint: 'Boşlukları kaç hafif vuruş dolduruyor',
  variation: 'Çeşitlilik',
  variationHint: 'Ölçüler birbirinden ne kadar farklı',
  groove: 'Groove',
  grooveHint: 'Zamanlama ve ses şiddeti ızgaradan ne kadar ayrılıyor',
  seed: 'Seed',
  lockSeed: "Seed'i kilitle",
  seedHint: 'Kapalıyken her beat yeni bir seed alır.',
  seedInvalid: (max) => `0 ile ${max} arasında bir tam sayı gir.`,
  make: 'Beat oluştur',
  making: 'Gönderiliyor',

  states: {
    QUEUED: 'Sırasını bekliyor',
    GENERATING: 'Kalıp yazılıyor',
    RENDERING: 'Ses işleniyor',
    COMPLETED: 'Hazır',
    FAILED: 'Başarısız',
  },
  attempt: (attempt) => `${attempt}. deneme. Önceki tamamlanmadı.`,
  slow: 'Bu, normalden uzun sürüyor. Beat sırasını kaybetmez, son beatlerde bulabilirsin. Hiçbir şey olmazsa worker çalışıyor mu diye bak.',
  reconnecting: 'Bağlantı koptu. Sayfa kendisi yeniden bağlanıyor.',

  play: 'Çal',
  stop: 'Durdur',
  loadingSound: 'Ses yükleniyor',
  volume: 'Ses',
  anotherTake: 'Bir tane daha',
  keepSeed: "Bu seed'i kilitle",
  seedKept: 'Ayarlarda kilitli',
  downloadMidi: 'MIDI indir',
  downloadWav: 'WAV indir',

  grid: 'Sekiz ölçü',
  bar: (bar) => `${bar}. ölçü`,
  fill: 'atak',
  startAt: (bar) => `${bar}. ölçüden başla`,

  recent: 'Son beatler',
  noRecent: 'Beatlerin burada listelenecek.',
  open: 'Aç:',
  reuse: 'Kullan',
  reuseOf: (beat) => `Şu beatin ayarlarını kullan: ${beat}`,

  edited: 'Düzenlendi',
  openParent: 'Aslını aç',
  downloadNote:
    'MIDI dosyasında yalnızca notalar var. Ses seviyesi ve akort WAV dosyasında. Susturulan çalgılar ikisinde de yok.',
  editFailed: 'Değişikliklerin kayıtlı. Yeniden işlemek için tekrar dene.',
  edit: {
    open: 'Düzenle',
    title: (rhythm) => `Düzenle: ${rhythm}`,
    intro: (seed) =>
      `${seed} seedli beat olduğu gibi kalır. Senin hâlin, kendi dosyalarıyla yeni bir beat olarak kaydedilir.`,
    tooOld:
      'Bu beat, vuruşlar saklanmaya başlamadan önce yapıldığı için düzenlenemez. Ayarları ve seedi aynı beati yeniden verir.',
    otherVersion: 'Bu beati üretecin eski bir sürümü yaptığı için düzenlenemez.',
    changes: 'Değişiklikler',
    undo: 'Geri al',
    redo: 'Yinele',
    original: 'Aslına dön',
    save: 'Yeni beat olarak kaydet',
    close: 'Kapat',
    leaveTitle: 'Kaydetmeden çıkılsın mı?',
    leaveText: 'Değişikliklerin yalnızca bu sayfada. Çıkarsan kaybolur.',
    stay: 'Düzenlemeye devam et',
    discard: 'Değişiklikleri sil',
    noPreview: 'Beati değişikliklerin olmadan duyuyorsun',
    patternChanged: (count) =>
      count === 1
        ? 'Usulün ana vuruşlarından biri eksik, yani temel kalıp değişti.'
        : `Usulün ${count} ana vuruşu eksik, yani temel kalıp değişti.`,
    silent: 'Hiçbir şey duyulmuyor. Kaydetmeden önce bir vuruş ekle veya bir çalgıyı aç.',
    tool: 'Tıklama ne yapar',
    tools: { strokes: 'Ekle ve sil', strength: 'Kuvvet' },
    toolHints: {
      strokes: 'Shift ile tıklarsan kuvvetli vuruş eklenir.',
      strength: 'Vuruşa tıkla: hafif, normal, kuvvetli.',
    },
    strengths: { soft: 'hafif', normal: 'normal', strong: 'kuvvetli' },
    grid: 'Vuruşlar',
    cell: (stroke, bar, beat, strength) =>
      `${stroke}, ölçü ${bar}, vuruş ${beat}${strength ? `, ${strength}` : ''}`,
    panel: 'Ses ve tuşlar',
  },

  playing: {
    panel: 'Kayıt',
    record: 'Kayda başla',
    stopRecording: 'Kaydı bitir',
    recording: 'Kayıtta',
    stepMode: (key) => `Adım modu (${key})`,
    quantize: 'Çaldıklarımı ızgaraya oturt',
    click: 'Kayıtta metronom',
    shortcuts: 'Kısayollar',
    keys: 'Tuşlar',
    keysHint: 'Bir tuşa basınca çalgısı çalar. Değiştirmek için buradan seç ve başka bir tuşa bas.',
    pressKey: 'Tuşa bas',
    keyTaken: (stroke) => `Bu tuş zaten şunu çalıyor: ${stroke}.`,
    keyRefused: 'Bu tuşun başka bir görevi var veya kullanılamıyor. Başka bir tuşa bas, vazgeçmek için Escape.',
    resetKeys: 'Tuşları sıfırla',
    delay: 'Vuruşlarımın gecikmesi, ms',
    delayHint: 'Kaydedilen vuruşlardan düşülür. Geç kalıyorlarsa ölç, örneğin kablosuz kulaklıkta.',
    measure: 'Ölç',
    help: {
      space: 'Boşluk',
      play: 'çal ve durdur',
      record: 'canlı kaydı başlat ve bitir',
      escape: 'kaydı bitir',
      step: 'adım modu: tuşlar imleçteki vuruşu ekler ve siler',
      arrows: 'imleci ızgarada gezdir',
      enter: 'imleçteki vuruşu ekle veya sil',
      strengths: 'imleçte hafif, normal, kuvvetli',
      strong: 'Çalgı tuşuna Shift ile basmak kuvvetli vuruştur.',
    },
    calibration: {
      title: 'Gecikmeyi ölç',
      intro: '12 tık duyacaksın. Herhangi bir tuşla veya çıkan alana dokunarak eşlik et.',
      start: 'Başla',
      tap: 'Tıkla birlikte vur',
      taps: (count) => `${count} vuruş`,
      failed: 'Tıklara yakın yeterli vuruş yoktu. Sesi aç ve yeniden dene.',
      result: (delay) =>
        delay === 0
          ? 'Vuruşların tam tıkla birlikte geliyor.'
          : `Vuruşların tıktan ${Math.abs(delay)} ms ${delay > 0 ? 'sonra' : 'önce'} geliyor.`,
      use: (delay) => `${delay} ms kullan`,
      again: 'Yeniden dene',
    },
  },
  sound: {
    listening: 'Dinleme sesi',
    title: 'Ses',
    hint: 'Seviye, akort ve susturma beatle kaydedilir. Solo yalnızca dinlemek içindir. Çift tıklama kaydırıcıyı sıfırlar.',
    darbuka: 'Darbuka akordu',
    volume: 'Seviye',
    tuning: 'Akort',
    semitones: 'yarım ses',
    mute: 'Sustur',
    solo: 'Solo',
  },
  code: (code) => `Kod: ${code}`,
  unreachable: {
    title: 'Sunucu yanıt vermiyor',
    text: 'Backend çalışıyor mu bak, sonra tekrar dene. Ayarların duruyor.',
  },
  unknownProblem: {
    title: 'Sunucu bunu yapamadı',
    text: "Tekrar dene. Yine olursa backend log'unda bu kodu ara.",
  },
  problems: {
    INVALID_REQUEST: {
      title: 'Sunucu ayarları kabul etmedi',
      text: "Tempo ve seed'i kontrol et, sonra beati yeniden oluştur.",
    },
    TEMPO_OUT_OF_RANGE: {
      title: 'Bu tempo aralığın dışında',
      text: 'Alanın yanındaki aralıktan bir tempo seç.',
    },
    UNKNOWN_USUL: {
      title: 'Bu ritim artık yok',
      text: 'Sayfayı yenile ve başka bir ritim seç.',
    },
    TOO_MANY_ACTIVE_JOBS: {
      title: 'Aynı anda çok fazla beat oluşturuluyor',
      text: 'Biri bitene kadar bekle, sonra tekrar dene.',
    },
    INVALID_EDIT: {
      title: 'Sunucu değişiklikleri kabul etmedi',
      text: 'Son değişikliği geri al, sonra yeniden kaydet. Sayfa ve sunucu sürümleri farklı olabilir.',
    },
    MODEL_VERSION_CHANGED: {
      title: 'Bu beat artık düzenlenemez',
      text: 'Üretecin başka bir sürümü kullanılıyor. Yeni bir beat oluştur ve onu düzenle.',
    },
    KIT_NOT_FOUND: {
      title: 'Bu beatin sesleri eksik',
      text: 'Yine de vuruşları değiştirip kaydedebilirsin. Kaydedilen beatin sesi doğru olur.',
    },
    JOB_NOT_FOUND: {
      title: 'Böyle bir beat yok',
      text: 'Yeni bir beat oluştur veya son beatlerden birini aç.',
    },
    STORAGE_UNAVAILABLE: {
      title: 'Dosyalar şu an okunamıyor',
      text: 'Depolama çalışıyor mu bak, sonra tekrar dene. Beat kaybolmadı.',
    },
    SERVICE_UNAVAILABLE: {
      title: 'Sunucu hazır değil',
      text: 'Veritabanı çalışıyor mu bak, sonra tekrar dene. Ayarların duruyor.',
    },
  },
  failures: {
    INVALID_REQUEST: {
      title: 'Worker bu beati kabul etmedi',
      text: 'Backend ve worker sürümleri farklı olabilir. İkisini de yeniden derle, sonra tekrar dene.',
    },
    UNKNOWN_USUL: {
      title: 'Worker bu ritmi tanımıyor',
      text: 'Backend ve worker sürümleri farklı olabilir. İkisini de yeniden derle, sonra tekrar dene.',
    },
    MESSAGE_REJECTED: {
      title: 'Worker isteği okuyamadı',
      text: 'Backend ve worker sürümleri farklı olabilir. İkisini de yeniden derle, sonra tekrar dene.',
    },
    GENERATION_FAILED: {
      title: 'Kalıp yazılamadı',
      text: 'Bir tane daha oluştur. Aynı ayarları ve yeni bir seed kullanır.',
    },
    RENDERING_FAILED: {
      title: 'Ses işlenemedi',
      text: 'Bir tane daha oluştur. Aynı ayarları ve yeni bir seed kullanır.',
    },
    WORKER_CRASHED: {
      title: 'Worker bu beatte birkaç kez durdu',
      text: 'Bir tane daha oluştur. Aynı ayarları ve yeni bir seed kullanır.',
    },
    STORAGE_FAILED: {
      title: 'Dosyalar kaydedilemedi',
      text: 'Depolama çalışıyor mu bak, sonra tekrar dene.',
    },
    TIMED_OUT: {
      title: 'Beat çok uzun sürdü',
      text: 'Worker çalışıyor mu bak, sonra tekrar dene.',
    },
    INTERNAL_ERROR: {
      title: 'Worker içinde bir hata oluştu',
      text: "Tekrar dene. Yine olursa worker log'una bak.",
    },
  },
  decodeFailed: {
    title: 'Bu tarayıcı sesi çalamıyor',
    text: 'WAV dosyasını indir ve başka bir programda aç.',
  },
  fileUnreadable: {
    title: 'Vuruşlar düzenlenemiyor',
    text: 'Beatin veri dosyası okunamıyor. Beati yine de çalabilir ve indirebilirsin.',
  },
  strokesUnreadable: {
    title: 'Vuruşlar gösterilemiyor',
    text: 'MIDI dosyası okunamıyor. Beati yine de çalabilir ve indirebilirsin.',
  },
}
