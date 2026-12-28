# Panduan Membuat Plugin

Bot ini menggunakan **Baileys** (tanpa Chromium) dan memuat plugin secara otomatis dari folder `plugins/`. Anda tidak perlu mengedit `index.js` untuk menambah, menonaktifkan sementara, atau menghapus fitur.

## Cara Kerja Pemuat Plugin

- Saat bot dijalankan, semua file berakhiran `.js` di dalam folder `plugins/` dimuat otomatis (diurutkan berdasarkan nama file).
- **Menonaktifkan sementara**: tambahkan awalan `_` pada nama file (contoh: `plugins/_joke.js`). File berawalan `_` akan dilewati oleh loader.
- **Menghapus plugin**: hapus file `.js` dari `plugins/` lalu jalankan ulang bot. Menghapus plugin tidak akan membuat bot maupun plugin lain error.
- **Menu otomatis**: perintah `!menu` selalu dibuat ulang dari daftar plugin yang berhasil dimuat.
- **Isolasi error**: error saat memuat (`require`) atau saat menjalankan fungsi `run()` satu plugin hanya dicatat ke log dan tidak menghentikan bot maupun plugin lain.

## Kontrak Plugin

Setiap file plugin wajib mengekspor objek dengan properti berikut:

| Properti | Wajib | Tipe | Keterangan |
| --- | --- | --- | --- |
| `name` | Ya | `string` | Nama unik plugin (untuk log). |
| `commands` | Ya | `string[]` | Daftar command pemicu (contoh: `["!halo", "!hi"]`). |
| `description` | Ya | `string` | Deskripsi singkat yang tampil di `!menu`. |
| `run` | Ya | `async function` | Fungsi handler yang dipanggil saat command cocok. |
| `match` | Tidak | `"exact" \| "prefix" \| "prefix_space"` | Mode pencocokan command (default: `"exact"`). |

### Mode `match`

- `"exact"` *(default)*: pesan harus sama persis dengan command (`msg.body === cmd`). Contoh: `!ping`, `!sticker`, `!s`.
- `"prefix"`: pesan diawali command (`msg.body.startsWith(cmd)`). Contoh: `!brat`, `!cuaca`.
- `"prefix_space"`: pesan diawali command diikuti spasi (`msg.body.startsWith(cmd + " ")`). Contoh: `!ai `.

### Parameter `run()`

Fungsi `run` menerima satu objek konteks:

```js
async run({ client, msg, config, MessageMedia, sock })
```

- `client`: adapter pengiriman pesan (kompatibel dengan plugin lama). Mendukung:
  - `client.sendMessage(to, "teks")`
  - `client.sendMessage(to, media, { sendMediaAsSticker: true, stickerName, stickerAuthor })` *(konversi otomatis memakai `ffmpeg` / `ffmpeg-static` + metadata EXIF lewat `node-webpmux`)*
  - `client.sendMessage(to, media, { asImage: true, caption })` *(untuk mengubah stiker WebP kembali ke PNG)*
- `msg`: adapter pesan masuk Baileys yang menyediakan:
  - `msg.from`, `msg.body`, `msg.timestamp`, `msg.type`, `msg.mimetype`
  - `msg.hasMedia`, `msg.downloadMedia()`
  - `msg.hasQuotedMsg`, `msg.getQuotedMessage()`
  - `msg.reply("teks")`
  - `msg.raw` *(objek pesan asli Baileys jika dibutuhkan fitur lanjutan)*
- `config`: objek konfigurasi hasil pembacaan `.env` dan nilai default di `index.js`.
- `MessageMedia`: class pembantu media (`new MessageMedia(mimetype, base64Data, filename)`).
- `sock`: instance socket asli Baileys (untuk kebutuhan lanjutan seperti reaksi, polling, atau moderasi grup).

## Contoh Menambah Plugin Baru

1. Buat file baru di `plugins/`, misalnya `plugins/halo.js`:

```js
module.exports = {
  name: "halo",
  commands: ["!halo", "!hi"],
  description: "Membalas sapaan pengguna.",
  match: "exact",
  async run({ msg }) {
    await msg.reply("Halo juga!");
  },
};
```

2. Restart bot (`npm start` atau `node index.js`).
3. Plugin langsung aktif dan otomatis muncul di `!menu`.

## Login, Konfigurasi `.env`, dan Pterodactyl

Salin `.env.example` menjadi `.env`:

```bash
cp .env.example .env
```

Pengaturan penting:

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `LOGIN_METHOD` | `pairing` | Pilih `pairing` (kode 8 digit di terminal) atau `qr` (QR Code di terminal). |
| `PHONE_NUMBER` | *(kosong)* | Nomor WA untuk mode `pairing` (contoh: `6281234567890`). Jika kosong, bot akan menanyakan di terminal. |
| `AUTH_DIR` | `auth_info` | Folder sesi login WhatsApp (otomatis masuk `.gitignore`). |
| `OWNER_NUMBER` | *(kosong)* | Nomor owner yang selalu diizinkan dan bisa mengatur whitelist (contoh: `6281234567890`). |
| `WHITELIST_FILE` | `whitelist.json` | File JSON daftar nomor whitelist (otomatis masuk `.gitignore`). |
| `SERVER_PORT` / `PORT` | `3000` | Port dashboard status. Di Pterodactyl, `SERVER_PORT` dipakai otomatis lebih dulu. |
| `STICKER_NAME` | `tedi dev` | Nama pack stiker. |
| `STICKER_AUTHOR` | `tedi dev` | Nama pembuat stiker. |
| `STICKER_NAME_BRAT` | `tedi dev` | Nama pack khusus stiker `!brat`/`!tts`/`!ttp`. |

### Whitelist & Kontrol Akses

- Pengecekan whitelist dijalankan di inti [index.js](index.js) **sebelum** `!menu` maupun semua plugin (termasuk mendukung ID pengirim format `@lid` di Baileys, baik di chat pribadi maupun grup).
- Nomor di luar whitelist dan bukan owner akan diabaikan tanpa balasan.
- Perintah khusus **Owner**:
  - `!addwl 628xxx` — tambah nomor ke whitelist
  - `!delwl 628xxx` — hapus nomor dari whitelist
  - `!listwl` — tampilkan owner dan isi whitelist

Catatan menjalankan di **Pterodactyl (egg Node.js)**:

- Dashboard web hanya menampilkan **status koneksi dan daftar perintah** (tidak menampilkan QR Code, kode pairing, maupun nomor telepon).
- Semua proses login dilakukan lewat **console/terminal Pterodactyl**.
- Bot akan **auto-reconnect** jika koneksi terputus sementara, dan berhenti otomatis jika sesi benar-benar di-*logout* dari HP (hapus folder `auth_info/` untuk login ulang).
- Untuk stiker & `!toimg`, bot memakai `ffmpeg` sistem jika tersedia, atau otomatis memakai `ffmpeg-static` yang terpasang lewat `npm install`.

## Daftar Plugin Bawaan

| File | Command | Mode `match` | Keterangan |
| --- | --- | --- | --- |
| `plugins/ai.js` | `!ai` | `prefix_space` | Tanya jawab dengan asisten pintar AI. |
| `plugins/brat.js` | `!brat`, `!tts`, `!ttp` | `prefix` | Buat stiker teks dengan style brat. |
| `plugins/cuaca.js` | `!cuaca` | `prefix` | Cek informasi cuaca kota secara real-time. |
| `plugins/joke.js` | `!joke`, `!jokes` | `exact` | Mengambil candaan acak khas Indonesia. |
| `plugins/ping.js` | `!ping` | `exact` | Cek kecepatan respon bot. |
| `plugins/sticker.js` | `!sticker`, `!s` | `exact` | Konversi gambar/video menjadi stiker. |
| `plugins/toimg.js` | `!toimg` | `exact` | Mengubah stiker menjadi gambar biasa. |
