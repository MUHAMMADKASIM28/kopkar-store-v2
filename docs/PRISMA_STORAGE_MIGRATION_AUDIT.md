# Audit migrasi Prisma dan storage provider

Status: audit awal pada branch `refactor/prisma-s3-foundation`.
Tanggal: 2026-12-07.

Dokumen ini adalah peta kerja, bukan izin menjalankan migrasi atau mengubah database produksi.

## Prinsip cutover

- Semua akses PostgreSQL aplikasi pada target akhir menggunakan Prisma.
- Supabase PostgreSQL tetap menjadi provider database sementara.
- AWS SDK S3 menjadi satu-satunya provider object storage runtime; target MinIO, Cloudflare R2, atau AWS S3.
- Business logic tidak boleh mengimpor Supabase SDK atau AWS SDK secara langsung.
- Simpan object key stabil di database, bukan URL publik/signed provider.
- Tidak menjalankan `db push`, `migrate deploy`, perubahan DDL produksi, pemindahan objek, penghapusan bucket, atau penghapusan Supabase Auth sebelum rencana cutover ditinjau dan diuji.

## Ketergantungan yang terkonfirmasi pada source

### Database / RPC

File yang sudah diperiksa:

- `app/actions/checkout.ts`: memakai Supabase RPC `checkout_order`. RPC ini saat ini menjadi batas transaksi penting untuk validasi harga/diskon dari database, penguncian stok, pembuatan order dan order items.
- `app/actions/cart.ts`: baca/tulis `carts` memakai Supabase JS.
- `app/actions/auth.ts`: baca `users` dan `members`, hapus `sessions` saat logout memakai Supabase JS.
- `app/actions/address.ts`, `app/actions/order.ts`, `app/actions/admin-*.ts`: perlu dipindahkan bertahap setelah audit transaksi per aksi.

Daftar action yang perlu audit detail dan migrasi:
- `address.ts`
- `admin-auth.ts`
- `admin-banners.ts`
- `admin-dashboard.ts`
- `admin-discounts.ts`
- `admin-orders.ts`
- `admin-products.ts`
- `admin-store-sale.ts`
- `admin-users.ts`
- `auth.ts`
- `cart.ts`
- `checkout.ts`
- `order.ts`
- `app/login/actions.ts`

### Storage

File yang sudah diperiksa:

- `lib/supabase/storage.ts`: upload gambar produk langsung ke bucket Supabase dan menghasilkan public URL; membuat signed URL bukti pembayaran.
- `lib/storage/payment-proof.ts`: validasi path bukti pembayaran dan membuat signed URL melalui Supabase Admin SDK.
- Jalur upload/delete di action admin produk, banner, dan order perlu dipetakan sebelum adapter diganti.

Target abstraksi:
- `StorageService` dengan operasi upload, delete, dan create download URL.
- Implementasi S3-compatible melalui AWS SDK; tidak ada Supabase SDK di runtime.
- Konfigurasi bucket, endpoint, region, credentials, public/private mode melalui environment.
- Database menyimpan object key; konversi key menjadi URL dilakukan oleh storage adapter.

## Risiko dan invariants yang harus dipertahankan

1. Checkout harus tetap satu transaksi atomik: validasi item/kuantitas, ambil harga dan diskon tepercaya dari DB, lock stok, kurangi stok, simpan order dan item snapshot.
2. Pembatalan hanya berlaku untuk order pending dan unpaid serta mengembalikan stok satu kali.
3. Penjualan manual dan update produk/stok harus mempertahankan transaksi atomik dan stock movement.
4. Tunai/kredit dapat diproses sesuai aturan bisnis saat ini; QRIS/Kopocket harus menunggu verifikasi bukti pembayaran sebelum proses/pengiriman.
5. Sesi customer/admin, rate limiting login, logout lintas perangkat, dan masa berlaku sesi harus tetap konsisten.
6. Relasi historis order/order items, snapshot harga/diskon, dan status log tidak boleh berubah saat migrasi.
7. Validasi server-side dan otorisasi harus tetap berlaku; jangan mengandalkan UI atau data member ID dari browser.

## Catatan schema Prisma

- Snapshot schema berada di `prisma/schema.prisma`.
- `Discount.product_ids` adalah nullable PostgreSQL `text[]`; saat ini ditandai `Unsupported("text[]")?` dan harus ditangani dengan parameterized SQL Prisma sampai bentuk kolom dinormalisasi secara terencana.
- Sejumlah partial/expression indexes dan CHECK constraints tidak seluruhnya dapat direpresentasikan oleh Prisma schema; perlu dipertahankan lewat SQL migration yang ditinjau.
- FK `users.id` dan `admin_sessions.user_id` masih mengarah ke `auth.users`; ketergantungan Supabase Auth perlu rencana cutover terpisah, tidak dihapus pada tahap ini.
- Supabase RLS, Storage policies, grants, triggers, functions/RPC, dan Realtime behavior perlu inventaris lengkap sebelum keputusan mempertahankan, mengganti, atau menghapusnya.

## Tahapan implementasi yang disarankan

1. Selesaikan audit read/write untuk semua action dan page loader, termasuk daftar tabel, RPC, trigger, dan storage bucket yang dipakai.
2. Siapkan koneksi `DATABASE_URL` secara privat pada environment lokal dan Vercel. Jangan kirim credential melalui chat atau commit.
3. Cocokkan schema Prisma dengan database live melalui introspection read-only dan review drift. Jangan melakukan baseline/deploy sebelum diff diperiksa.
4. Buat repository Prisma per domain; mulai dari read-only katalog/produk, lalu cart/address, kemudian order dan admin.
5. Pindahkan transaksi kritis ke Prisma interactive transaction atau SQL parameterized yang berjalan melalui Prisma, dengan pengujian concurrency dan rollback.
6. Ganti seluruh storage call dengan interface dan adapter Supabase Storage terlebih dahulu; uji key baru dan kompatibilitas legacy URL.
7. Tambahkan adapter S3-compatible setelah konfigurasi bucket/endpoint tersedia; uji upload, private download URL, delete, ukuran/tipe file dan rollback.
8. Migrasikan object lama dengan verifikasi checksum/metadata dan mapping URL lama ke object key; jangan menghapus sumber sebelum verifikasi.
9. Rencanakan cutover Auth, RLS, functions, triggers, dan provider Supabase secara terpisah setelah semua dependency aplikasi hilang.
10. Jalankan staging, regression, build, dan smoke test; produksi hanya setelah approval eksplisit.

## Prasyarat sebelum runtime dipindahkan

- `DATABASE_URL` belum dikonfirmasi tersedia pada environment Vercel/lokal. Prisma client saat ini belum digunakan oleh action aplikasi.
- Jangan mengubah action produksi agar memakai Prisma sampai koneksi staging/credential privat tersedia dan konektivitas teruji.
- Cabang ini belum digabung dan belum dideploy oleh pekerjaan audit ini.


## Hasil audit lanjutan pada action

Pemeriksaan source berikut mengonfirmasi ketergantungan tambahan:

- `app/actions/admin-products.ts`: daftar, statistik, ekspor, verifikasi admin, serta create/update produk kini melalui Prisma. Create/update memakai transaksi interaktif, row lock `FOR UPDATE`, dan pencatatan `stock_movements` dalam transaksi yang sama. Upload dan cleanup objek masih memakai Supabase Storage. Penghapusan produk masih memakai RPC `admin_delete_product_atomic` sampai alur delete dipindahkan dengan invariant relasi historis dan pemeriksaan referensi gambar yang setara.
- `app/actions/admin-banners.ts`: CRUD banner dan lookup produk; upload/public URL/delete pada bucket `banners`; pemeriksaan referensi gambar.
- `app/actions/admin-orders.ts`: query `orders` dan `order_items`; RPC `admin_update_order`.
- `app/actions/admin-store-sale.ts`: lookup admin, produk, diskon; RPC `record_manual_sale_atomic`.
- `app/actions/order.ts`: query/update `orders`; upload/delete bukti pada bucket `payment-proofs`; RPC `cancel_customer_order`.
- `app/login/actions.ts`: RPC `authenticate_member_with_rate_limit` dan `create_customer_session`.

Implikasi implementasi:
- Migrasi produk dan banner tidak hanya mengganti query ORM; pengelolaan object harus dipindahkan ke StorageService dan menjaga pemeriksaan referensi sebelum delete.
- Admin update order, checkout, cancel order, manual sale, dan simpan/hapus produk harus mempertahankan atomicity. Jangan memecah langkah transaksi menjadi beberapa query Prisma terpisah tanpa transaction boundary yang setara.
- Login customer perlu desain ulang rate-limit dan pembuatan sesi dalam transaksi yang aman sebelum RPC lama dihentikan.


## Pemeriksaan fungsi PostgreSQL live (read-only)

Pemeriksaan katalog `pg_proc` dan `has_function_privilege` pada project Supabase menemukan fungsi `SECURITY DEFINER` yang masih dapat dieksekusi oleh role `authenticated`:

- `admin_update_order(text, text, text)`
- `record_manual_sale_atomic(...)`
- `is_admin_user()`

Dua fungsi mutasi pertama harus menjadi prioritas audit otorisasi. Source aplikasi memanggil RPC admin melalui server-side Supabase client; sebelum memindahkannya, pastikan tidak ada jalur browser/client yang memerlukan grant `authenticated`. Fungsi `is_admin_user()` adalah helper kebijakan/otorisasi dan perlu dipertahankan sesuai kebutuhan RLS. Tidak ada grant yang diubah pada pemeriksaan ini.

Fungsi live yang teridentifikasi dan perlu dipertahankan atau diganti dengan transaksi Prisma mencakup `admin_delete_product_atomic`, `admin_save_product_atomic`, `admin_update_order`, `authenticate_admin_with_rate_limit`, `authenticate_member_with_rate_limit`, `cancel_customer_order`, `checkout_order`, dua overload `create_customer_session`, `record_manual_sale_atomic`, `touch_customer_session`, dan `verify_member_login`. Fungsi trigger/helper seperti `notify_order_realtime_change` dan `sync_order_member_identity` juga perlu diperiksa bersama trigger yang menggunakannya.

Catatan: `create_new_order` masih ada di database dan bukan SECURITY DEFINER; perlu dipastikan apakah masih direferensikan oleh aplikasi sebelum diputuskan untuk dipertahankan atau dipensiunkan. Tidak ada function, grant, trigger, atau tabel yang diubah.


## Inventaris trigger live dan kesiapan environment

### Trigger pada schema public

- `carts.trg_carts_updated` → `update_updated_at()`
- `members.trg_members_updated` → `update_updated_at()`
- `orders.orders_realtime_notify` → `notify_order_realtime_change()`
- `orders.trg_orders_updated` → `update_updated_at()`
- `orders.trg_sync_order_member_identity` → `sync_order_member_identity()`
- `products.trg_products_updated` → `update_updated_at()`
- `user_addresses.trg_user_addresses_updated` → `update_updated_at()`

Trigger timestamp dan sinkronisasi identitas perlu dipertahankan atau dipindahkan ke service/transaction secara eksplisit. Trigger notifikasi order terkait Realtime; jika nantinya Realtime tidak dipakai, perlu pengganti event/refresh UI sebelum trigger dihentikan. Tidak ada trigger yang diubah.

### Environment Vercel

Daftar environment variable Vercel diperiksa dengan nilai rahasia tidak didekripsi. Saat ini yang terdaftar hanya:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Belum ada `DATABASE_URL` yang terdaftar. Karena itu runtime Prisma belum dapat diuji di Preview/Production. Saya tidak membaca atau menampilkan nilai secret.

## Konfigurasi yang dibutuhkan dari pemilik proyek

1. **Sekarang:** buat `DATABASE_URL` di Vercel untuk environment **Preview saja** terlebih dahulu, memakai connection string PostgreSQL Supabase yang sesuai untuk aplikasi/serverless (pooler/session mode yang didukung Prisma adapter). Jangan isi Production dulu.
2. **Lokal:** tambahkan `DATABASE_URL` pada file `.env.local` di komputer Anda; jangan commit file tersebut.
3. **Sumber nilai:** ambil connection string dari Supabase Dashboard → Project Settings → Database → Connection string. Pilih konfigurasi pooler yang direkomendasikan untuk koneksi aplikasi serverless; jangan menyalin password ke chat.
4. **Kemudian:** setelah koneksi Preview tervalidasi dan regression test lulus, atur Production dengan persetujuan terpisah.
5. **Nanti untuk storage S3:** siapkan endpoint, bucket, region, access key dan secret key untuk provider yang dipilih. Belum diperlukan pada tahap Prisma database.
6. **Domain perusahaan:** belum diperlukan untuk refactor database/storage; konfigurasi domain dilakukan saat fase deployment/cutover.

Jangan mengubah atau menghapus environment Supabase yang sekarang; aplikasi aktif masih menggunakannya.


## Implementasi Prisma produk tahap 2

Pada commit implementasi setelah audit awal:

- `getAdmin()` memvalidasi sesi admin dan role melalui Prisma `users`, bukan query Supabase JS.
- `saveAdminProduct()` membuat/memperbarui produk melalui repository Prisma.
- Perubahan stok dikunci dengan `SELECT ... FOR UPDATE`; update produk dan catatan `stock_movements` berjalan dalam satu transaksi.
- Produk baru dengan stok awal positif mencatat pergerakan `manual_in`, sama seperti perilaku RPC sebelumnya.
- Upload gambar tetap dilakukan ke bucket Supabase `products`. Jika transaksi database gagal, objek upload baru dibersihkan. Pembersihan gambar lama hanya dilakukan setelah commit dan bersifat best-effort agar kegagalan storage tidak membatalkan secara semu penyimpanan yang sudah commit.
- `deleteAdminProduct()` masih menggunakan RPC lama dan belum dimigrasikan.
- Belum ada perubahan schema, migration, grant, policy, trigger, bucket, atau data produksi.

Pengujian wajib setelah pull lokal: TypeScript, production build, tambah produk dengan stok awal, edit tanpa perubahan stok, edit dengan penambahan/pengurangan stok dan verifikasi satu baris stock movement yang sesuai, upload gambar baru, serta kegagalan validasi/upload. Jangan uji penghapusan pada tahap ini.


## Status implementasi pada branch (2026-12-07)

- Seluruh Server Action database dan seluruh halaman customer/admin yang sebelumnya
  memakai Supabase JS sudah dipindahkan ke Prisma atau Server Action Prisma.
- Proxy tidak lagi mengakses Supabase; validasi sesi final dilakukan server-side
  melalui Prisma.
- Tidak ada Supabase SDK di runtime aplikasi. Upload, delete, URL publik, dan signed
  URL menggunakan AWS SDK S3-compatible.
- File legacy Supabase Storage harus disalin sebelum bukti pembayaran lama dapat
  ditandatangani ulang. Jalankan `npm run storage:migrate:s3` untuk dry-run, lalu
  `npm run storage:migrate:s3 -- --apply` setelah environment S3 dan Supabase sumber
  disiapkan. Script memverifikasi SHA-256 dan tidak menghapus objek sumber.
- Database `DATABASE_URL` masih bisa menunjuk ke Supabase PostgreSQL sebagai provider
  sementara; aplikasi memakai Prisma dan tidak bergantung pada Supabase API/Auth.
  Perpindahan PostgreSQL ke VPS dilakukan dengan backup/restore dan cutover terpisah.
- Admin account create/list/update memakai Prisma. Pembuatan akun baru membutuhkan
  manual SQL cutover draft untuk melepaskan FK lama ke auth.users. Draft tidak dijalankan.
- CI terbaru sedang memvalidasi schema, TypeScript, dan production build; jangan
  menganggap lulus sampai status workflow menyatakan success.
