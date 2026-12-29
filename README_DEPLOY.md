# Serene Crest — 360° Virtual Tour Demo

ക്ലയന്റുകൾക്ക് (റിസോർട്ടുകൾ / ഹോംസ്റ്റേകൾ / വില്ലകൾ) നേരിട്ട് കാണിച്ചു കൊടുക്കാനുള്ള **പ്രൊഫഷണൽ, 100% Self-Hosted, മൊബൈൽ-ഫസ്റ്റ് 360° വെർച്വൽ ടൂർ ഡെമോ**.

---

## 1. കമ്പ്യൂട്ടറിൽ ഓപ്പൺ ചെയ്യാൻ (Local Demo)

- **`Start-Demo.bat`** ഫയൽ ഡബിൾ ക്ലിക്ക് ചെയ്യുക.
- ബ്രൗസറിൽ `http://localhost:8080` താനേ തുറക്കും.
- *(നിങ്ങളുടെ ഫോണിൽ വൈഫൈ വഴി നോക്കണമെങ്കിൽ ടെർമിനലിൽ `node server.js` റൺ ചെയ്യുക; ശ്രദ്ധിക്കുക: `index.html` നേരിട്ട് `file://` ആയി തുറക്കരുത്, WebGL 360° ടെക്സ്ചറുകൾക്ക് HTTP സർവർ നിർബന്ധമാണ്.)*

---

## 2. ഇന്റർനെറ്റിൽ സൗജന്യമായി ലൈവ് ചെയ്യാൻ (Client Pitch Link)

1. **[Cloudflare Pages](https://pages.cloudflare.com/)** അല്ലെങ്കിൽ **[Netlify Drop](https://app.netlify.com/drop)** ഓപ്പൺ ചെയ്യുക.
2. ഈ ഫോൾഡർ മുഴുവൻ ഡ്രാഗ് & ഡ്രോപ്പ് ചെയ്ത് അപ്‌ലോഡ് ചെയ്യുക (`node_modules` ഇല്ല, വെറും ~7.8 MB മാത്രം!).
3. ഉടൻ തന്നെ `https://your-demo.pages.dev` പോലുള്ള ഫാസ്റ്റ് HTTPS ലിങ്ക് കിട്ടും — ഫോണിലും ക്ലയന്റിന്റെ മുന്നിലും **1–2 സെക്കൻഡിൽ** ലോഡ് ചെയ്യും!
   - ഇതിനൊപ്പമുള്ള **`_headers`** ഫയൽ **1 വർഷത്തെ Immutable CDN Cache** (`Cache-Control: public, max-age=31536000, immutable`) ഓട്ടോമാറ്റിക് ആയി സെറ്റ് ചെയ്യും.

---

## 3. പുതിയൊരു റിസോർട്ടിന്റെ ഫോട്ടോകൾ ചേർക്കാൻ

1. 360° ക്യാമറയിൽ (Insta360 / Ricoh Theta / DSLR) എടുത്ത **2:1 equirectangular** ഫോട്ടോകൾ (seam-free) ഈ 3 സൈസിൽ `assets/panos/`-ൽ ഇടുക:
   - `<id>_preview.webp` — `1024×512` (ഫാസ്റ്റ് ആദ്യ ലോഡിംഗിന്)
   - `<id>_2k.webp` — `2048×1024` (മൊബൈലിന്)
   - `<id>_4k.webp` — `4096×2048` (ഡെസ്ക്ടോപ്പിന്)
   - `assets/thumbs/<id>.webp` — `360×192` (തംബ്‌നെയിലിന്)
2. **`js/tour-data.js`** ഫയലിൽ റിസോർട്ട് പേര്, WhatsApp നമ്പർ, റൂം പേരുകൾ, ഹോട്ട്‌സ്‌പോട്ട് (`yaw`, `pitch`), മാപ്പ് പിൻ സ്ഥാനങ്ങൾ (`mapPos`) എന്നിവ മാറ്റിയാൽ മതി.
3. **`index.html`**-ലെ `<title>`, `og:title`, `og:image` എന്നിവ ക്ലയന്റിന്റെ യഥാർത്ഥ ഡൊമെയ്നിലേക്ക് മാറ്റുക.

---

## 4. ഉൾപ്പെടുത്തിയ സവിശേഷതകൾ (Misty Queen-നേക്കാൾ മെച്ചപ്പെടുത്തിയത്)

- **Zero-seam DSLR 360° panoramas** (`8192×4096` സോഴ്സ്, Exact `2:1` equirectangular, കട്ടിംഗ്/ജോയിന്റ് ഇല്ല!).
- **Progressive Adaptive Loading:** ആദ്യം `~25–35 KB` പ്രിവ്യൂ → മൊബൈലിൽ `2K WebP` (`~100–170 KB`) / ഡെസ്ക്ടോപ്പിൽ `4K WebP` (`~300–700 KB`+) + Neighbor preloading.
- **100% Self-Hosted (`vendor/`):** പുറത്തുനിന്നുള്ള CDN ആശ്രയിക്കേണ്ട, ഓഫ്‌ലൈനിലും പ്രവർത്തിക്കും.
- **Clean Responsive UI:** Overlap ഇല്ലാത്ത Header, `Menu` drawer, `Hide/Show Scenes` thumbnail strip, `Book Stay` (തീയതി hardcoded അല്ല, നാളെ മുതൽ താനേ മാറും → WhatsApp enquiry!).
- **Estate SVG Floor Map:** ഏത് റൂമിലേക്കും ഒരൊറ്റ ക്ലിക്കിൽ ജമ്പ് ചെയ്യാം.
- **Controls:** Zoom `+/-`, Auto-rotate, **Mobile Gyroscope**, **Ambient Nature Sound** (Web Audio API — 0 KB ഡൗൺലോഡ്!), **Direct Scene Share Link** (`#scene=...`), **Fullscreen**.
- **Info Hotspots:** റൂമിന്റെ വലിപ്പവും സവിശേഷതകളും കാണിക്കുന്ന പോപ്പ്-അപ്പ് കാർഡുകൾ.

---

*Demo Image Credit: Real DSLR 360° equirectangular panoramas sourced from [Poly Haven](https://polyhaven.com/) (CC0 Public Domain — free for commercial demos without attribution).*
