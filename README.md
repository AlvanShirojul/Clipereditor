# Rangkai Studio — Clipereditor

![Version](https://img.shields.io/badge/version-0.1.0-blue)
![Platform](https://img.shields.io/badge/platform-Windows%20x64-0078D4)
![Node.js](https://img.shields.io/badge/Node.js-24-339933)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6)

**Editor video pendek berbasis AI yang berjalan secara lokal di komputer Windows.**

Rangkai Studio membantu kreator mengolah rekaman menjadi konten pendek dengan alur kerja manual maupun berbantuan AI. Aplikasi menggunakan antarmuka browser dengan server lokal dan penyimpanan proyek berbasis JSON.

## Fitur utama

- Penyuntingan video, pemotongan klip, undo dan redo.
- Transkripsi offline melalui Whisper.cpp.
- Pemilihan momen dan pembuatan short berbantuan AI.
- Caption, efek suara, transisi dan motion B-roll.
- Impor video melalui yt-dlp untuk materi yang diizinkan.
- Ekspor MP4 melalui Remotion, Smart Cut atau Lossless.
- Pengelolaan dan duplikasi proyek.
- Integrasi layanan AI cloud opsional.

## Persyaratan sistem

| Komponen | Persyaratan |
| --- | --- |
| Sistem operasi | Windows x64 |
| Runtime | Node.js 24 dan npm |
| Pemrosesan video | FFmpeg dan FFprobe pada PATH |
| Browser | Chrome atau Edge; Chromium sebagai alternatif |
| Internet | Instalasi awal dan fitur online |
| Opsional | Whisper.cpp, yt-dlp, kunci API pribadi |

## Instalasi

Unduh atau clone repositori:

```bash
git clone https://github.com/AlvanShirojul/Clipereditor.git
cd Clipereditor
```

### Cara praktis di Windows

1. Jalankan `Pasang.cmd` dan pilih opsi 1. Gunakan opsi 2 jika perlu memasang prasyarat melalui WinGet.
2. Jalankan `Rangkai.cmd` dan tunggu server siap.
3. Buka [http://127.0.0.1:5173](http://127.0.0.1:5173) jika browser tidak terbuka otomatis.
4. Biarkan terminal server aktif selama penyuntingan.

### Cara manual untuk pengembang

Pastikan Node.js, npm dan FFmpeg tersedia, lalu jalankan:

```bash
npm ci
npm run dev
```

Untuk membangun dan menjalankan versi produksi:

```bash
npm run build
npm start
```

## Penggunaan

1. Buka editor dan masukkan video sumber.
2. Gunakan penyuntingan manual atau analisis berbantuan AI.
3. Sesuaikan klip, caption dan elemen visual.
4. Periksa hasil melalui preview, pilih mode ekspor, lalu simpan video MP4.

| Mode ekspor | Kegunaan |
| --- | --- |
| Remotion | Komposisi dengan efek, caption animasi dan elemen tambahan |
| Smart Cut | Potongan video dengan caption statis |
| Lossless | Penyalinan stream tanpa encoding ulang; batas potongan dapat mengikuti keyframe |

Smart Cut dan Lossless tidak menyertakan efek suara tambahan.

## Konfigurasi AI dan alat tambahan

Penyuntingan manual tidak membutuhkan API key. Untuk transkripsi lokal, gunakan opsi 4 pada `Pasang.cmd` untuk memasang Whisper dan modelnya. Pilih Whisper.cpp dan analisis momen lokal di pengaturan aplikasi.

Layanan cloud seperti Groq, OpenAI dan Gemini dapat dikonfigurasi sesuai kebutuhan melalui pengaturan. Penggunaan layanan tersebut dapat dikenakan biaya atau batas kuota oleh penyedia. Lihat [Panduan API](Panduan-API.html) dan [contoh konfigurasi](.env.example).

Perintah tambahan:

```bash
npm run setup:whisper
npm run setup:youtube
npm run update:ytdlp
npm run demo:video
```

## Teknologi

React, TypeScript, Vite, Express, Remotion, FFmpeg, Zustand, Zod dan Whisper.cpp (opsional).

## Struktur repositori

```text
Clipereditor/
├── public/              # Aset publik
├── scripts/             # Instalasi dan pengujian
├── server/              # Backend lokal
├── shared/              # Kode bersama
├── skills/              # Templat dan skill
├── src/                 # Antarmuka aplikasi
├── .env.example         # Contoh konfigurasi
├── MULAI.txt            # Petunjuk penggunaan
├── Panduan-API.html     # Panduan layanan API
├── Pasang.cmd           # Instalasi Windows
├── Rangkai.cmd          # Peluncur aplikasi
└── package.json         # Dependensi dan perintah npm
```

## Pengujian

```bash
npm run typecheck
npm run build
npm test
```

Pengujian lengkap memerlukan lingkungan Windows dan alat multimedia yang sesuai. Lihat [MULAI.txt](MULAI.txt) untuk prosedur pengujian tambahan.

## Privasi dan keamanan

- Jangan mengunggah `.env`, kunci API, data proyek atau log pribadi ke repositori.
- Fitur cloud dapat mengirim audio, transkrip atau konteks proyek ke penyedia yang dipilih.
- Aplikasi ditujukan untuk penggunaan lokal oleh satu pengguna; jangan mengekspos port server langsung ke internet.
- Cadangkan data proyek dan media sumber sebelum memperbarui aplikasi.
- Gunakan hanya video dan audio yang Anda miliki atau berhak gunakan.

## Kontribusi dan pelaporan masalah

Laporkan bug atau usulkan peningkatan melalui [GitHub Issues](https://github.com/AlvanShirojul/Clipereditor/issues). Sertakan langkah reproduksi, versi aplikasi dan informasi lingkungan tanpa menyertakan rahasia atau data pribadi.

## Lisensi

Lisensi proyek utama belum dicantumkan dalam repositori. Informasi dependensi pihak ketiga tersedia di [THIRD-PARTY.txt](THIRD-PARTY.txt). Jangan menganggap kode ini memiliki lisensi open-source tertentu sebelum pemilik menetapkannya.

---

**Rangkai Studio** · Clipereditor · [AlvanShirojul](https://github.com/AlvanShirojul)
