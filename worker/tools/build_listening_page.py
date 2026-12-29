# ruff: noqa: RUF001, E501 (the page text is Turkish)
"""Writes index.html next to the files of the sound test: players, loop switches, answer fields, a copy button.

    uv run python tools/build_listening_page.py ../output/sound-test-2

The page opens from the disk, without a server. It is for the project owner and therefore in Turkish.
"""

import argparse
import html
import json
import wave
from pathlib import Path

# Sections in the order of their importance. A file: path relative to the page, name, what to listen for.
SECTIONS = [
    {
        "title": "Dark: yeni ana döngü",
        "intro": "Sentez davul, sert 808, aynı sıcak pad, piyano melodi ve üç destek katmanı birlikte: "
        "cevap melodisi, bir oktav alttan piyano, yumuşak pluck. Cızırtı kapalı.",
        "files": [("dark/1-main.wav", "1-main", "Üstüne rap söyler misin? Melodi hâlâ yalnız mı?")],
        "questions": ["Karakter korunmuş mu?", "Rahatsız eden bir ses ya da gürültü var mı?"],
    },
    {
        "title": "Hard: üç farklı yön",
        "intro": "Üçü de 170 BPM, davul ve 808 önde. Bip, lead, çan tonu ve parazit yok. "
        "Bunlar aynı döngünün çeşitlemeleri değil, üç ayrı fikir.",
        "files": [
            (
                "hard/A-weight.wav",
                "A: ağırlık",
                "Uzun kayan 808, iki notalı alçak bakır motifi, yaylanan metal.",
            ),
            (
                "hard/B-machine.wav",
                "B: makine",
                "Kırık kick, kesik 808, vurulan metal, alçak yaylılar, teyp durması.",
            ),
            (
                "hard/C-void.wav",
                "C: boşluk",
                "Neredeyse boş: tek kick, uzun 808, alçak piyano, ters yankı, koyu koro pad.",
            ),
        ],
        "choice": ("Hangi yön?", ["A", "B", "C", "karışım (nota yaz)", "hiçbiri"]),
        "questions": [
            "Hâlâ oyun müziği gibi gelen bir şey var mı? Hangisi?",
            "Seçtiğin yönde eksik ya da fazla olan ne?",
        ],
    },
    {
        "title": "Dark: destek katmanları tek tek",
        "intro": "1-main ile karşılaştır. Her dosyada tek bir fikir var.",
        "files": [
            ("dark/6-alone.wav", "6-alone", "Destek yok, yalnız piyano (karşılaştırma için)."),
            ("dark/2-counter-only.wav", "2-counter-only", "Yalnız cevap melodisi."),
            ("dark/3-octave-only.wav", "3-octave-only", "Yalnız bir oktav alttan piyano."),
            ("dark/4-pluck-only.wav", "4-pluck-only", "Yalnız yumuşak pluck."),
            ("dark/5-bell.wav", "5-bell", "1-main ile aynı, ana melodi çan sesiyle."),
        ],
        "checks": ("Ana döngüde kalsın", ["cevap melodisi", "alt oktav", "pluck"]),
        "questions": ["Piyano mu çan mı?"],
    },
]

ROUND_2 = """<p class="warning">Bu sayfadaki sesleri <strong>henüz kimse dinlemedi</strong>. Yalnızca ölçüldüler
(kırpılma, düşük frekanslar, döngü noktası, gürültü). Ölçüm, kulağa iyi geldiklerini göstermez.</p>
<p>Kulaklık tak, sesi bir kez ayarla. Dosyalar aynı yükseklikte (aradaki fark en çok yarım desibel). Sıra önem sırasıdır; yarıda
bırakırsan da baştakiler cevaplanmış olur. Her dosya döngüyü iki kez çalar, ortadaki ek yeri gerçek döngü
noktasıdır. "Döngü" açıkken tarayıcı başa dönerken çok kısa bir boşluk bırakabilir; bu dosyanın hatası
değildir. Toplam çalma süresi __MINUTES__ dakika; karşılaştırmalar ve yazmayla 25 dakikanın altında kalır.</p>
"""

PAGE = """<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>usul-beat-studio: dinleme</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; max-width: 760px; margin: 24px auto; padding: 0 16px;
  background: #14161a; color: #e6e6e6; }
h1 { font-size: 22px; } h2 { font-size: 18px; margin-top: 32px; border-bottom: 1px solid #333; }
.warning { border: 1px solid #c9a227; padding: 8px 12px; border-radius: 6px; }
.file { background: #1d2026; border-radius: 8px; padding: 10px 12px; margin: 10px 0; }
.file audio { width: 100%; margin: 6px 0; }
.row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
input[type=text], textarea, select { background: #0f1114; color: inherit; border: 1px solid #3a3f48;
  border-radius: 4px; padding: 5px 8px; font: inherit; }
input[type=text], textarea { width: 100%; box-sizing: border-box; }
button { font: inherit; padding: 8px 16px; border-radius: 6px; border: 0; background: #3f7ddb; color: white;
  cursor: pointer; }
small, .hint { color: #9aa0aa; }
</style>
</head>
<body>
<h1>__TITLE__</h1>
__INTRO____SECTIONS__
<h2>Gönder</h2>
<p><button id="copy">Cevapları kopyala</button> <span id="copied" class="hint"></span></p>
<textarea id="out" rows="10" readonly></textarea>
<script>
const fields = [...document.querySelectorAll('[data-key]')]
const store = '__STORE__'
let saved = {}
try { saved = JSON.parse(localStorage.getItem(store) || '{}') } catch { saved = {} }
const value = (field) => (field.type === 'checkbox' ? (field.checked ? 'evet' : '') : field.value.trim())

function answers() {
  const lines = ['__ANSWERS__']
  let section = ''
  for (const field of fields) {
    if (!value(field)) continue
    if (field.dataset.section !== section) {
      section = field.dataset.section
      lines.push('', '## ' + section)
    }
    lines.push(field.dataset.label + ': ' + value(field))
  }
  return lines.join('\\n')
}

function update() {
  for (const field of fields) saved[field.dataset.key] = value(field)
  try { localStorage.setItem(store, JSON.stringify(saved)) } catch {}
  document.getElementById('out').value = answers()
}

for (const field of fields) {
  const before = saved[field.dataset.key]
  if (before) {
    if (field.type === 'checkbox') field.checked = true
    else field.value = before
  }
  field.addEventListener('input', update)
}
update()

const players = [...document.querySelectorAll('audio')]
for (const player of players) {
  player.addEventListener('play', () => players.forEach((other) => other !== player && other.pause()))
}
for (const box of document.querySelectorAll('input[data-loop]')) {
  box.addEventListener('change', () => { box.closest('.file').querySelector('audio').loop = box.checked })
}
document.getElementById('copy').addEventListener('click', async () => {
  update()
  const out = document.getElementById('out')
  let done = false
  try { await navigator.clipboard.writeText(out.value); done = true } catch {
    out.select()
    done = document.execCommand('copy')
  }
  document.getElementById('copied').textContent = done ? 'Kopyalandı.' : 'Kopyalanamadı, alttaki metni seç.'
})
</script>
</body>
</html>
"""


def seconds(path: Path) -> float:
    with wave.open(str(path), "rb") as audio:
        return audio.getnframes() / audio.getframerate()


class Fields:
    def __init__(self, section: str) -> None:
        self.section = section

    def attributes(self, key: str, label: str) -> str:
        return (
            f'data-key="{html.escape(self.section + "|" + key)}" data-section="{html.escape(self.section)}" '
            f'data-label="{html.escape(label)}"'
        )

    def text(self, key: str, label: str) -> str:
        return (
            f'<p><label>{html.escape(label)}<br><input type="text" {self.attributes(key, label)}></label></p>'
        )


def player(fields: Fields, source: str, name: str, hint: str) -> str:
    options = '<option value="">puan</option>' + "".join(f"<option>{n}</option>" for n in range(1, 6))
    return f"""<div class="file">
<div class="row"><strong>{html.escape(name)}</strong><span class="hint">{html.escape(hint)}</span></div>
<audio controls preload="none" src="{html.escape(source)}"></audio>
<div class="row"><label><input type="checkbox" data-loop> döngü</label>
<select {fields.attributes(source + " puan", name + " puanı (1-5)")}>{options}</select></div>
<input type="text" placeholder="not" {fields.attributes(source + " not", name + " notu")}>
</div>"""


def section(number: int, data: dict) -> str:
    fields = Fields(f"{number}. {data['title']}")
    parts = [f"<h2>{html.escape(fields.section)}</h2>", f"<p>{html.escape(data['intro'])}</p>"]
    parts += [player(fields, *each) for each in data["files"]]
    if "choice" in data:
        label, choices = data["choice"]
        options = '<option value="">seç</option>' + "".join(
            f"<option>{html.escape(c)}</option>" for c in choices
        )
        parts.append(
            f"<p><label>{html.escape(label)} <select {fields.attributes(label, label)}>{options}</select></label></p>"
        )
    if "checks" in data:
        label, names = data["checks"]
        boxes = " ".join(
            f'<label><input type="checkbox" {fields.attributes(name, label + ", " + name)}> {html.escape(name)}</label>'
            for name in names
        )
        parts.append(f'<p class="row">{html.escape(label)}: {boxes}</p>')
    parts += [fields.text(question, question) for question in data.get("questions", [])]
    return "\n".join(parts)


def seed_section(listing: Path) -> dict:
    """The 8 beats of the rhythm generator, next to the folder of the page."""
    files = []
    for seed in json.loads(listing.read_text(encoding="utf-8")):
        name = f"seed-{seed['seed']}"
        sounds = ", ".join(seed["sounds"].values())
        files.append(
            (f"../{listing.parent.name}/{name}.wav", name, f"{seed['bpm']} BPM, {seed['key']}. {sounds}")
        )
        files.append(
            (f"../{listing.parent.name}/{name}-rhythm.wav", f"{name} (yalnız ritim)", "Davul ve 808.")
        )
    return {
        "title": "Dark: ritim üreticisinden 8 beat",
        "intro": "Faz 2. Tempo, ton, davul kalıbı, hat roll'ları, 808 ve davul/808 sesleri her beat'te seed'den "
        "geliyor. Akorlar ve melodiler hepsinde AYNI (yalnız tona taşındı); onlar faz 3. Beat'leri ayırt etmek "
        'için "yalnız ritim" dosyalarına bak. Yeni davul ve 808 sesleri de var, onları daha önce duymadın.',
        "files": files,
        "questions": [
            "Hangileri birbirine fazla benziyor? (numaralar)",
            "Hangileri üstüne rap söylenecek kadar iyi? (numaralar)",
            "Bozuk ya da yanlış gelen bir beat ya da ses var mı? Hangisi?",
        ],
    }


def build(
    directory: Path,
    sections: list[dict],
    *,
    title: str = "Dinleme: ses testi, ikinci tur",
    intro: str = ROUND_2,
    store: str = "usul-listening-round-2",
    answers: str = "Dinleme cevapları (ses testi, ikinci tur)",
) -> str:
    total = 0.0
    for data in sections:
        for source, _, _ in data["files"]:
            total += seconds(directory / source)  # Fails here if a file of the page is missing.
    body = "\n".join(section(number, data) for number, data in enumerate(sections, 1))
    page = PAGE.replace("__TITLE__", title).replace("__INTRO__", intro).replace("__SECTIONS__", body)
    page = page.replace("__STORE__", store).replace("__ANSWERS__", answers)
    return page.replace("__MINUTES__", str(max(1, round(total / 60))))


def main() -> None:
    parser = argparse.ArgumentParser(description="The listening page of the sound test.")
    parser.add_argument("directory", type=Path, help="the output folder of usul-beat sound-test")
    arguments = parser.parse_args()
    page = arguments.directory / "index.html"
    sections = list(SECTIONS)
    listing = arguments.directory.resolve().parent / "rhythm-dark" / "seeds.json"
    if listing.is_file():  # After the two questions about the sound itself, before the single layers.
        sections.insert(2, seed_section(listing))
    page.write_text(build(arguments.directory, sections), encoding="utf-8", newline="\n")
    print(f"{page.resolve()}")


if __name__ == "__main__":
    main()
