import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';

describe('local Order QR generation', () => {
  it('creates a data URL for ORDER-{id}', async () => {
    const src = await QRCode.toDataURL('ORDER-42', {
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
    });
    expect(src.startsWith('data:image/png;base64,')).toBe(true);
    expect(src.length).toBeGreaterThan(100);
  });
});
