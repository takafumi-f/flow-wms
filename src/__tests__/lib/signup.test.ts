import { isSignupEnabled } from '@/lib/utils/signup';

describe('isSignupEnabled', () => {
  it('[U-SGN-01] 指定がなければ、本番環境だけ受け付けない', () => {
    expect(isSignupEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(isSignupEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(isSignupEnabled({ NODE_ENV: 'production', SIGNUP_ENABLED: '' })).toBe(false);
  });

  it('[U-SGN-02] 指定があれば、環境に関係なく従う', () => {
    expect(isSignupEnabled({ NODE_ENV: 'production', SIGNUP_ENABLED: 'true' })).toBe(true);
    expect(isSignupEnabled({ NODE_ENV: 'development', SIGNUP_ENABLED: 'false' })).toBe(false);
  });

  it('[U-SGN-03] true 以外の値では受け付けない', () => {
    expect(isSignupEnabled({ NODE_ENV: 'development', SIGNUP_ENABLED: '1' })).toBe(false);
  });
});
