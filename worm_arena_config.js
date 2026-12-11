/**
 * Konfigurasi Supabase - Worm Arena Nusantara
 * ============================================================
 * CARA AKTIFKAN MULTIPLAYER ONLINE (2+ perangkat, lewat internet):
 *
 * 1. Buat project gratis di https://supabase.com
 * 2. Project Settings -> API:
 *      - Project URL  -> tempel ke SUPABASE_URL
 *      - anon/public key -> tempel ke SUPABASE_ANON_KEY
 *    (JANGAN pernah memakai service_role key di file frontend ini.)
 * 3. SQL Editor -> jalankan seluruh isi worm_arena_supabase_schema.sql
 * 4. Ubah ENABLE_SUPABASE menjadi true.
 * 5. Upload ke hosting (Netlify / Vercel / GitHub Pages) dan buka di dua perangkat.
 *
 * Mode demo lokal (ENABLE_SUPABASE=false) hanya untuk akun/progres lokal.
 * MULTIPLAYER ONLINE TIDAK AKAN BERJALAN dalam mode demo.
 */
window.WORM_ARENA_CONFIG = {
  ENABLE_SUPABASE: true,
  SUPABASE_URL: "https://qmdwhxhktusczhwsvwse.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_g2RL2L5yhA8vnETgoSM_VA_bcv9pKsE"
};
