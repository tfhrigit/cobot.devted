# Panduan Membuat Plugin

Bot ini memuat plugin secara otomatis dari folder `plugins/`. Anda tidak perlu mengedit `index.js` untuk menambah, menonaktifkan sementara, atau menghapus fitur.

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
async run({ client, msg, config, MessageMedia })
```

- `client`: instance `Client` dari `whatsapp-web.js`.
- `msg`: objek pesan masuk dari event `message_create`.
- `config`: objek konfigurasi hasil pembacaan `.env` dan nilai default di `index.js`.
- `MessageMedia`: class `MessageMedia` dari `whatsapp-web.js`.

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

## Konfigurasi `.env` dan API Key

Salin `.env.example` menjadi `.env` jika ingin mengubah port, metadata stiker, atau endpoint API:

```bash
cp .env.example .env
```

Jika plugin baru membutuhkan API key rahasia:

1. Simpan key di `.env` (file ini sudah masuk `.gitignore`):
   ```env
   CONTOH_API_KEY=rahasia_anda
   ```
2. Tambahkan placeholder kosong di `.env.example`:
   ```env
   CONTOH_API_KEY=
   ```
3. Baca melalui `process.env.CONTOH_API_KEY` atau tambahkan ke fungsi `buildConfig()` di `index.js` agar tersedia lewat `config`.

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
