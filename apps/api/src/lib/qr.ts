import QRCode from 'qrcode';

export async function renderQrSvg(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    margin: 1,
    width: 320,
    errorCorrectionLevel: 'M',
  });
}

export async function renderQrPng(text: string): Promise<Buffer> {
  return QRCode.toBuffer(text, {
    type: 'png',
    margin: 2,
    width: 512,
    errorCorrectionLevel: 'M',
  });
}
