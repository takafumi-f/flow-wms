// 画面で読み込みと実行を許可するものを決める（Content-Security-Policy）
export function buildCsp(nonce: string, isProduction: boolean): string {
  return [
    "default-src 'self'",
    // 開発サーバーは、変更の反映とエラー表示に eval を使う
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProduction ? '' : " 'unsafe-eval'"}`,
    // グラフの高さなど、要素に直接書いたスタイルを使っている
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isProduction ? ["frame-ancestors 'none'"] : []),
  ].join('; ');
}
