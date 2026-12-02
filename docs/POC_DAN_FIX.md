# PoC dan perbaikan (untuk dipahami satu kelompok)

Jalankan semua PoC: `npx hardhat test test/poc/poc.test.cjs`
Tes lama tetap harus lulus: `npm test`

`contracts/poc/BlockBidAuctionVulnerable.sol` = salinan kontrak ASLI yang sengaja dibiarkan rentan. Jangan di-deploy.
Setiap PoC punya dua tes: **VULNERABLE** (serangan berhasil) dan **FIXED** (serangan gagal / fungsi sudah aman).

| # | Temuan | Lokasi (asli) | Referensi (cek ulang sebelum submit) | Perbaikan |
|---|---|---|---|---|
| 1 | Seller boleh bid di lelangnya sendiri | `commitBid` di BlockBidAuction.sol | CWE-840 (Business Logic Errors) | `require(msg.sender != a.seller)` |
| 2 | Bid + salt bocor lewat `getCommitHash` (eth_call) | `getCommitHash`, `App.jsx` ~baris 246 | CWE-200 (Exposure of Sensitive Information) | Fungsi dihapus; hash dihitung di client |
| 3 | Challenge nonce bisa ditimpa orang lain | `server.cjs`, route `/api/auth/nonce` | CWE-799 (Improper Control of Interaction Frequency) | Pakai ulang challenge yang masih berlaku |
| 4 | Rate limit hanya di `/api/auth` | `server.cjs` | CWE-770 | Limiter umum di `/api` |

## Cara kerja serangan (inti yang harus dijelaskan saat QnA)
**#1** Seller commit bid cadangan lebih tinggi sebelum tahu apa pun. Di fase reveal semua bid yang sudah di-reveal terlihat di chain,
jadi seller menunggu detik terakhir lalu hanya reveal kalau bid-nya mengalahkan semua orang. Kalau tidak, dia diam, dan deposit
yang hangus kembali ke dia sendiri. Seller jadi punya opsi gratis untuk membatalkan penjualan setelah melihat semua bid.
**Sisa risiko:** seller masih bisa pakai wallet kedua (Sybil). Kontrak tidak bisa mencegah itu, hanya mempersulit.

**#2** `getCommitHash` adalah fungsi `view`, tapi memanggilnya dari frontend = request `eth_call` ke RPC node yang isinya
(calldata) memuat `bidValue` dan `salt` apa adanya. Siapa pun yang bisa melihat request itu (provider RPC, proxy, log) tahu bid
sebelum fase reveal, lalu bisa bid +1 wei. Itu merusak tujuan sealed-bid.

**#3** Dulu setiap request nonce menimpa challenge lama. Orang lain bisa terus meminta nonce untuk address korban sehingga
login korban selalu gagal. Sekarang challenge yang masih berlaku dikembalikan, bukan ditimpa. Dampak kecil dan sudah ada rate limit.

## Yang BELUM diperbaiki (sengaja, catat sebagai risiko yang diterima atau temuan)
- Bid dan salt disimpan di `localStorage`: rentan kalau ada XSS. Dibutuhkan agar user bisa reveal setelah refresh.
- Deposit membocorkan batas bawah bid (deposit >= bid). Ini trade-off desain.
- Self-register Bidder/Viewer terbuka untuk siapa saja (Sybil).
- `avatar_url` menerima URL http/https apa saja.

## CVSS v4.0
Sengaja tidak diisi. Hitung sendiri pakai kalkulator resmi FIRST, lalu jelaskan tiap metrik di laporan.
Hasil tes dan screenshot harus dari hasil jalanmu sendiri.
