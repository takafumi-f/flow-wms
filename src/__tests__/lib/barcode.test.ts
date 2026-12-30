import {
  detectBarcodeType,
  validateEAN13,
  validateEAN8,
  parseGS1,
  parseBarcode,
} from '@/lib/utils/barcode';

describe('detectBarcodeType', () => {
  it('[U-BAR-01] 数字13桁をEAN-13と判定する', () => {
    expect(detectBarcodeType('4901234567890')).toBe('EAN13');
  });

  it('[U-BAR-02] 数字8桁をEAN-8と判定する', () => {
    expect(detectBarcodeType('96385074')).toBe('EAN8');
  });

  it('[U-BAR-03] 英数字をCODE128と判定する', () => {
    expect(detectBarcodeType('ABC-12345')).toBe('CODE128');
    expect(detectBarcodeType('LOT001')).toBe('CODE128');
  });

  it('[U-BAR-04] 先頭の記号でGS1-128と判定する', () => {
    expect(detectBarcodeType(']C1011234567890128')).toBe('GS1_128');
  });

  it('[U-BAR-05] 空文字は不明とする', () => {
    expect(detectBarcodeType('')).toBe('UNKNOWN');
  });
});

describe('validateEAN13', () => {
  // 日本のJANコード（EAN-13の一種）のテスト
  it('[U-BAR-06] チェックデジットが正しいEAN-13は有効', () => {
    // sum(490123456789): 4+27+0+3+2+9+4+15+6+21+8+27 = 126 → check = (10-6)%10 = 4
    expect(validateEAN13('4901234567894')).toBe(true);
  });

  it('[U-BAR-07] チェックデジットが違うEAN-13は無効', () => {
    expect(validateEAN13('4901234567891')).toBe(false);
  });

  it('[U-BAR-08] 13桁の数字以外は無効', () => {
    expect(validateEAN13('123456789012')).toBe(false);  // 12 digits
    expect(validateEAN13('12345678901234')).toBe(false); // 14 digits
    expect(validateEAN13('490123456789A')).toBe(false);  // non-digit
  });

  it('[U-BAR-09] すべて0のEAN-13は計算上有効', () => {
    // These are algorithmically valid EAN-13 codes
    const validCode = '0000000000000'; // All zeros has check digit 0
    expect(validateEAN13(validCode)).toBe(true);
  });
});

describe('validateEAN8', () => {
  it('[U-BAR-10] チェックデジットが正しいEAN-8は有効', () => {
    // 0000000: sum = 0, check = 0
    expect(validateEAN8('00000000')).toBe(true);
  });

  it('[U-BAR-11] チェックデジットが違うEAN-8は無効', () => {
    expect(validateEAN8('96385071')).toBe(false);
  });

  it('[U-BAR-12] 8桁の数字以外は無効', () => {
    expect(validateEAN8('1234567')).toBe(false);
    expect(validateEAN8('123456789')).toBe(false);
  });
});

describe('parseGS1', () => {
  it('[U-BAR-13] GS1-128からロット番号を取り出す', () => {
    // AI 10 = ロット番号
    const barcode = '10LOT-ABC-123';
    const result = parseGS1(barcode);
    expect(result.lotNumber).toBe('LOT-ABC-123');
  });

  it('[U-BAR-14] GS1-128から使用期限を取り出す', () => {
    // AI 17 = 使用期限 YYMMDD: 260630 = 2026-06-30
    const barcode = '17260630';
    const result = parseGS1(barcode);
    expect(result.expiryDate).toBeInstanceOf(Date);
    expect(result.expiryDate?.getFullYear()).toBe(2026);
    expect(result.expiryDate?.getMonth()).toBe(5); // 0-indexed
    expect(result.expiryDate?.getDate()).toBe(30);
  });

  it('[U-BAR-15] 解析できないGS1-128は空の結果にする', () => {
    const result = parseGS1('XXXXXXXX');
    expect(result.itemCode).toBeUndefined();
    expect(result.lotNumber).toBeUndefined();
    expect(result.expiryDate).toBeUndefined();
  });
});

describe('parseBarcode', () => {
  it('[U-BAR-16] 正しいEAN-13は、種類と有効を返す', () => {
    const result = parseBarcode('4901234567894');
    expect(result.type).toBe('EAN13');
    expect(result.isValid).toBe(true);
    expect(result.value).toBe('4901234567894');
  });

  it('[U-BAR-17] チェックデジットが違うEAN-13は、無効を返す', () => {
    const result = parseBarcode('4901234567891');
    expect(result.type).toBe('EAN13');
    expect(result.isValid).toBe(false);
  });

  it('[U-BAR-18] 英数字のコードは、CODE128で有効を返す', () => {
    const result = parseBarcode('SHP-001-2026');
    expect(result.type).toBe('CODE128');
    expect(result.isValid).toBe(true);
  });

  it('[U-BAR-19] 空文字は、不明で無効を返す', () => {
    const result = parseBarcode('');
    expect(result.type).toBe('UNKNOWN');
    expect(result.isValid).toBe(false);
  });
});
