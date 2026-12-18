# dsh-plugin-jarvis-core

Meta-orchestrator J.A.R.V.I.S. ringan untuk DeepSeek Harness (DSH): prompt ringkas, indeks tool live, pembersihan noise sebelum kompaksi, self-healing, dan pil status.

## Fitur Utama

- **Strict Mode hard bypass** — semua hook prompt/tool langsung kembali tanpa menyentuh prompt atau data tool saat preset sesi `strict`.
- **Persona ringkas** — direktif OODA-R <180 token untuk sesi non-strict.
- **Indeks kapabilitas live** — deskripsi satu baris berprioritas untuk tool aktif (browser, Android, web, shell, filesystem, context, teams).
- **Pembersihan pre-billion-context** — membuang escape ANSI, noise progress carriage-return, glyph spinner, baris kosong beruntun, dan baris log duplikat sebelum kompaksi; mencatat estimasi token yang dihemat.
- **Self-healing** — saat tool gagal, menyuntikkan satu petunjuk diagnostik (sekali per sesi + tool).
- **Memori kecil** — profil JSON ≤1.000 karakter di memori, diekspos lewat bridge.
- **Pil status** — terdaftar di slot resmi `shell.bottom`; sesi strict menampilkan `STANDBY - STRICT MODE`.

## Cara Instalasi

1. Letakkan folder ini di workspace, misalnya `~/Dokumen/deepseek-harness/default-workspace/jarvis-core-bundle`.
2. Di profil DSH aktif (`~/.dsh/profiles/<profil>/package.json`), tambahkan dependency link:
   ```json
   "@local/dsh-plugin-jarvis-core": "link:/path/ke/jarvis-core-bundle"
   ```
3. Tambahkan `"@local/dsh-plugin-jarvis-core"` ke `dsh.profile.bundles`.
4. Restart DSH dan refresh Web GUI agar bundle browser termuat.

Alternatif: pasang lewat halaman plugin manager di DSH bila tersedia.

## Contoh Penggunaan

Aktifkan bundle di profil, lalu buka sesi baru. Pil status muncul di bawah shell. Untuk sesi dengan preset Strict Mode, plugin otomatis pasif dan menampilkan `STANDBY - STRICT MODE`.

Bridge status (khusus GUI lokal):

```http
GET /api/dsh-plugin-jarvis-core/state?sessionId=<id>
```

```json
{ "ok": true, "strict": false, "phase": "ACT", "tool": "bash", "saved": 0, "memory": {} }
```

`POST` menerima `{ "memory": { ... } }`.

## Struktur File

- `src/index.ts` — host plugin (sumber kanonik)
- `src/client.ts` — pil browser (sumber kanonik)
- `index.js`, `client.js` — bundle runtime hasil transpile
- `cordis.patch.yml` — penyisipan bundle
- `package.json` — manifest bundle/client DSH

## Build

```sh
deno check src/index.ts src/client.ts
deno transpile --no-check src/index.ts -o index.js
deno transpile --no-check src/client.ts -o client.js
```
