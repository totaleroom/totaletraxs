# Totale Traxs — audit commit `735266b8c700263ea4ce7ba3ed1ba7435fa5d212`

**Putusan: NO-GO untuk rilis ini.** Audit statis dan build lokal, bukan deployment.[1][2]
Operasional pengguna menyebut server aplikasi `vps2`, sedangkan dokumen repo menyebutnya "VPS #1" dan menamai Instabox "VPS #2"; keduanya tidak boleh tertukar.[1][2]

## FAKTA — hasil yang diperiksa

- `git ls-remote ... refs/heads/main` = `735266b8c700263ea4ce7ba3ed1ba7435fa5d212`; checkout audit bersih.[8][14]
GitHub Actions run `47038413876` berakhir **failure**.[8][14]
Perintah pada clone audit `npm ci --no-audit --no-fund --silent && npm run build` keluar **1**: tiga `UNRESOLVED_IMPORT` untuk `../data/sampleData` pada `WorkspaceContext.tsx`, `ImportWizardModal.tsx`, dan `FileMenuBar.tsx`. `git ls-files src/data/sampleData.ts src/data/sampleData.tsx` mengembalikan kosong.[8][14]
CI menjalankan typecheck sebelum build, tetapi Dockerfile hanya menjalankan build; keduanya bukan bukti rilis lulus.[8][14]
- VPS2: container `totale-traxs-app-1` tetap image **`totale-traxs:38a91ac0d13299c173773b20624ddd67ab0d655c`**, health `healthy`, dan `https://traxs.totale.web.id/api/health` HTTP **200**. Container saat diperiksa memiliki **0 mount**; Compose produksi tidak memiliki volume maupun key auth/transit. Host memiliki 7.5 GiB RAM dan 4.0 GiB swap. Ini status **versi lama**, bukan keberhasilan commit baru.
- Instabox `metal`: `running`, Node `v22.23.3`, RAM tersedia sekitar 7.0 GiB.[1]
Port publik 3000, 3001, 8088 masing-masing terdaftar untuk **mirachat-frontend**, **diecut-room**, **trading-desk**; **tidak ada endpoint transit Traxs**.[1]
Port 3000 yang direkomendasikan panduan sudah terpakai, dan sandbox mengiklankan auto-suspend setelah 1800 detik.[1]
Kecocokan RAM/runtime bukan bukti relay sudah tersambung.[1]

## INFERENSI — temuan penghalang dari kode dan konfigurasi

1. **KRITIS — takeover Super Admin pada fresh install.** `POST /api/auth/admin/setup` publik (`server.ts:411–439`).[3][4][7]
Jika `adminCredential` kosong, `setupInitialSuperAdmin` menerima email yang terkonfigurasi, password pilihan pemanggil, dan identitas perangkat lalu mengeluarkan token admin (`authService.ts:925–1018`). `GET /api/auth/bootstrap-status` juga mengembalikan email penuh (`authService.ts:445–458`).[3][4][7]
Panduan membuat `ADMIN_BOOTSTRAP_SECRET` opsional; contoh Compose dan `.env.example` membiarkannya kosong. **Jangan membuka ingress sebelum admin dipra-inisialisasi; perbaikan permanen ialah setup yang mewajibkan secret sekali pakai/CLI lokal, bukan email saja.**[3][4][7]

2. **KRITIS — rilis tidak dapat dibangun.** Berkas contoh data hilang tetapi tiga komponen masih mengimpornya.[8][14]
Build lokal exit 1 dan CI merah.[8][14]
Tidak ada SHA kandidat hijau yang layak menggantikan produksi.[8][14]
Perbaiki impor/berkas di branch, jalankan `npm ci`, `npm run check`, `npm run build` dan CI sampai exit 0; baru uji image bertag SHA.[8][14]

3. **TINGGI — metadata auth belum persisten pada Compose produksi.** Kode baru menggunakan `AUTH_DATA_DIR/auth-registry.json` dan `.session-secret` (`authService.ts:114–175,278–348`), sedangkan container versi lama yang masih berjalan mempunyai 0 mount dan tidak dikonfigurasi untuk auth/transit. **Jika** image baru dipasang langsung lewat Compose produksi saat ini, metadata dan signing key dapat hilang saat container direcreate.[4][7]
Berkas registry yang rusak justru ditangkap lalu diganti data kosong (`authService.ts:281–293`), sehingga kegagalan dapat tampak seperti fresh install.[4][7]
Lampirkan volume privat persisten dan backup registry **serta** secret; jangan mount volume baru tanpa uji izin UID dan restore.[4][7]
Repo Compose punya volume sendiri tetapi bukan Compose produksi.[4][7]

4. **TINGGI — pencabutan sesi/perangkat tidak sekuat klaim.** Token HMAC memiliki `iat` tanpa batas umur dan `sid` tidak dicocokkan ke sesi aktif (`authService.ts:350–383,836–923`); `POST /api/auth/logout` hanya merespons `ok` (`server.ts:473–476`).[3][4][2]
Token tersalin dapat dipakai sesudah logout sampai akun/perangkat dicabut.[3][4][2]
Lebih buruk: pencabutan perangkat membebaskan slot pada kode undangan (`authService.ts:1264–1282`), sedangkan aktivasi ulang dengan kode yang masih aktif dapat menghapus `revokedAtIso` pada perangkat sama (`authService.ts:493–501,702–750`); token lama dengan fingerprint yang sama dapat berlaku lagi.[3][4][2]
Dokumentasi `:228` menyatakan token berhenti saat logout—salah.[3][4][2]
Cabut juga kode ketika mengisolasi perangkat, cegah re-enrollment yang dicabut, dan beri TTL/revocation sesi.[3][4][2]

5. **TINGGI — isolasi OPFS antar akun bisa bocor dan menghapus proyek.** Folder browser vault otomatis berasal dari bagian email sebelum `@` (`WorkspaceContext.tsx:667–685`).[12][13][2]
Dua akun seperti `a@domain1` dan `a@domain2` memakai folder yang sama. `writeVaultToDirectory` menulis proyek lalu menghapus file yang tidak terdapat pada payload akun aktif (`localVault.ts:491–518`).[12][13][2]
Ini bertentangan dengan klaim namespace per akun di dokumen; pakai ID akun sebagai identitas direktori dan uji migrasi dua akun pada origin/browser yang sama sebelum menyentuh data pengguna.[12][13][2]

6. **TINGGI — permukaan publik di balik gerbang anggota.** Rute dokumen (`server.ts:754,946,1014,1034,1055,1102`) dan `POST /api/assistant/command` (`server.ts:1153–1177`) tidak memakai `requireAuthenticatedMember`.[3][9][2]
Bila `GEMINI_API_KEY` aktif, siapa pun dapat memicu panggilan `generateContent`, menggunakan kuota AI tanpa akun (`assistantService.ts:14–23,61–64`). `getClientIp` juga mempercayai nilai pertama `X-Forwarded-For` untuk rate limiter auth (`server.ts:68–73`); efektivitas di Traefik produksi belum diuji.[3][9][2]
Terapkan auth/limit pada rute mahal dan pastikan proxy menimpa header tak tepercaya.[3][9][2]
Dokumen bahkan menyebut path `/api/assistant/interpret` sedangkan implementasi adalah `/api/assistant/command`.[3][9][2]

7. **TINGGI — klaim burn-after-read tidak dipastikan.** Server menghitung setiap `pull` sebagai satu dari empat upaya, bukan hanya dekripsi gagal (`transitBridgeService.ts:210–264`).[5][6][2]
Klien meminta `burn` setelah dekripsi tetapi mengabaikan status HTTP/gagal jaringan dan tetap menampilkan klaim "paket dimusnahkan" (`CrossDeviceSyncCard.tsx:242–270`).[5][6][2]
Drop dapat tertahan hingga TTL saat burn gagal, atau hangus setelah empat pull meskipun pengguna belum menerapkan hasil.[5][6][2]
Perbaiki ACK burn/status dan bahasa UI; uji gagal jaringan/pull ulang.[5][6][2]

## INFERENSI — ketepatan dokumentasi & topologi

- **Health palsu untuk split-node.** `server.ts:275–288` mengembalikan `ok:true` dan `topology:split_remote_relay` berdasarkan ada-tidaknya `TRANSIT_BRIDGE_URL`, bukan ping relay.[3][2]
Pemeriksaan `grep -E '"topology":"split_remote_relay"|"ok":true'` di spesifikasi menggunakan OR, sehingga mode lokal `ok:true` pun dianggap lulus.[3][2]
Uji `GET /api/health` pada kedua node, HTTP 401 tanpa secret, lalu push/status/pull/dekripsi/burn dengan akun uji di staging; cek 502/504, TTL, dan ingress 32 MB. **NOT RUN** karena relay belum ada.[3][2]
- **Compose repo tidak cocok untuk VPS2/Instabox apa adanya.** `docker-compose.yml:15` bind host `3000`, `:19` default `SERVER_ROLE=full`, `:31` mematok heap 1024 MB dan tidak membaca `NODE_OPTIONS` dari env, sementara panduan transit menyebut 320 MB dan Instabox port 3000 sudah dipakai.[7][1]
Compose produksi menggunakan routing Traefik berbeda; jangan menggantikannya dengan contoh repo, apalagi mengaktifkan auto-deploy branch `main` yang melewati gate SHA/CI (`DEPLOYMENT.md:90–112`).[7][1]
- **Klaim "hanya ciphertext" terlalu mutlak.** Relay menyimpan `accountId`, label perangkat, timestamp, jumlah proyek/tugas, ukuran payload, dan waktu snapshot sebagai metadata terbaca (`transitBridgeService.ts:29–39,145–166`); E2EE melindungi isi snapshot, bukan metadata.[5][3][2]
Proses dokumen/assistant juga menerima konten plaintext di server.[5][3][2]
Klaim "zero disk writes" dan "burn seketika" belum diukur secara runtime; mengosongkan referensi string JS bukan jaminan overwrite memori.[5][3][2]
- **Kunci sesi memegang terlalu banyak fungsi.** `getServerSecret` dipakai untuk menandatangani token, HMAC kode dan fingerprint, serta mengenkripsi kode tersimpan (`authService.ts:157–175,208–246,350–380`).[4][2]
Kehilangan/rotasi secret dapat memutus bukan hanya sesi tetapi login perangkat dan kode.[4][2]
Dokumen menyebut beberapa hash sebagai SHA-256 tanpa menjelaskan ketergantungan HMAC ini.[4][2]
Pisahkan kunci menurut fungsi atau jelaskan/migrasikan dampak rotasi.[4][2]
- **Kapasitas sync ≠ upload dokumen.** Batas default 16 MiB berlaku untuk panjang string `ciphertextBase64`, bukan plaintext (`transitBridgeService.ts:43–48,117–123`); maksimum teoritis isi sekitar **12 MiB sebelum overhead**, meski dokumen membahas upload berkas hingga 20 MB.[5][11][1]
Nyatakan batas snapshot dan uji dokumen besar/gambar tertanam.[5][11][1]
Passphrase E2EE diizinkan hanya enam karakter (`e2eeSync.ts:124–139`); ciphertext dapat diuji tebakan secara offline jika frasa lemah.[5][11][1]
- **Prosedur rollback di dokumen tidak aman untuk sistem yang sedang melayani.** `DEPLOYMENT.md:262–282` melakukan `git pull`, build, dan restart di checkout `/opt`, bukan membangun SHA hijau terpisah dan memindahkan image bertag. `git revert` atau rollback image tidak membalik perubahan IndexedDB/OPFS di browser.[1]
Butuh backup auth volume, checkpoint data browser pada profil staging, image lama, dan healthcheck sesudah swap.[1]

## DUGAAN / NOT RUN — batas verifikasi dan gate rilis berikutnya

- **Build/CI:** FAIL. Tiga impor hilang; sensor lokal `npm ci --no-audit --no-fund --silent && npm run build` exit **1**. Tidak ada perubahan kode dilakukan.
- **Produksi lama:** PASS untuk HTTP health **200** dan container `healthy`; **bukan** sertifikasi login atau data baru.
- **Persistensi auth aplikasi baru:** FAIL pada Compose produksi saat ini (tidak ada volume); perlu backup + mount dan uji restart/rollback di staging.
- **Instabox transit runtime:** PASS untuk Node/RAM saja. Port khusus, secret, URL, ingress 32 MB, RTT, 401, push–pull–burn: **NOT RUN** / belum tersedia.
- **Keamanan auth & OPFS:** FAIL audit statis; eksploitasi HTTP/browser tidak dijalankan.
- **CodeRabbit:** NOT RUN (CLI tidak terautentikasi pada pemeriksaan sebelumnya); tidak disajikan sebagai review bersih.

**Urutan aman:** perbaiki build dan celah auth/OPFS dalam branch; CI & test integrasi dua node hijau; backup data lokal uji dan auth registry+secret; deploy image bertag SHA melalui Compose VPS2 yang sudah ada; uji health+bootstrap admin+transit nyata; gagal → kembalikan tag image dan Compose lama, jangan hot-edit checkout produksi. Tidak ada deployment atau perubahan pada Instabox dilakukan dalam audit ini.

## Sources

[1] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/DEPLOYMENT.md — Deployment guide 735266b
[2] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/HERMES_INFRA_AND_SCHEMA_AUDIT.md — Infrastructure audit specification 735266b
[3] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/server.ts — Server routes 735266b
[4] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/server/authService.ts — Auth service 735266b
[5] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/server/transitBridgeService.ts — Transit service 735266b
[6] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/src/components/CrossDeviceSyncCard.tsx — Client sync card 735266b
[7] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/docker-compose.yml — Repository Compose 735266b
[8] https://github.com/totaleroom/totaletraxs/actions/runs/47038413876 — CI failure 735266b
[9] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/server/assistantService.ts — Assistant Gemini backend 735266b
[11] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/src/lib/e2eeSync.ts — Client encryption and merge 735266b
[12] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/src/context/WorkspaceContext.tsx — Workspace context 735266b
[13] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/src/lib/localVault.ts — Local vault 735266b
[14] https://github.com/totaleroom/totaletraxs/blob/735266b8c700263ea4ce7ba3ed1ba7435fa5d212/.github/workflows/ci.yml — CI workflow 735266b
