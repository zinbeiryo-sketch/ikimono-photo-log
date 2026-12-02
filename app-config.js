/* 公開してもよいキーだけをここへ設定します。
   - supabaseUrl / supabaseAnonKey: Supabaseプロジェクトの接続情報（手順は SUPABASE_SETUP.md）。
     anon key は公開前提のキーですが、データベース側のRLS（行レベルセキュリティ）が有効な前提で使います。
   - googleMapsApiKey: Google Maps JavaScript API のキー（手順は GOOGLE_MAPS_SETUP.md）。
     必ずHTTPリファラー制限を設定してください。
   service_role キーなどの秘密キーは、ここへ絶対に書かないでください。 */
window.IKIMONO_CONFIG = {
  supabaseUrl: 'https://ytunqwtpgsdczvbykwhy.supabase.co',
  supabaseAnonKey: 'sb_publishable_GBCk7M1_NIYXCiRNqm-Kwg_8mJaJqo_',
  googleMapsApiKey: 'AIzaSyBWQQBCOhx_PtqaVDN84AdHUY3no4e7owo',
  aiFunctionName: 'identify-fish'
};
