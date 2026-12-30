// 部分一致検索のパターンを作る。% や _ などの特殊文字は、文字そのものとして検索する
export function toLikePattern(keyword: string): string {
  return `%${keyword.replace(/[\\%_]/g, '\\$&')}%`;
}
