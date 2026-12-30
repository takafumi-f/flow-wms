import { buildCsp } from '@/lib/utils/csp';

const directive = (csp: string, name: string) => (
  csp.split('; ').find((d) => d.startsWith(`${name} `))
);

describe('buildCsp', () => {
  it('[U-CSP-01] 本番環境では、番号の付いたスクリプトだけを許可する', () => {
    const script = directive(buildCsp('abc', true), 'script-src');
    expect(script).toContain("'nonce-abc'");
    expect(script).not.toMatch(/unsafe/);
  });

  it('[U-CSP-02] 本番環境では、別のサイトへの埋め込みを禁止する', () => {
    expect(directive(buildCsp('abc', true), 'frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(directive(buildCsp('abc', false), 'frame-ancestors')).toBeUndefined();
  });
});
