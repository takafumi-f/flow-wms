import type PDFDocument from 'pdfkit';

/**
 * pdfkit を、Jest ではなく Node.js の機能で読み込む。
 * pdfkit が使うパッケージには ESM 形式だけのものがあり、Jest では読み込めないため
 */
const { createRequire } = process.getBuiltinModule('node:module');

export default createRequire(__filename)('pdfkit') as typeof PDFDocument;
