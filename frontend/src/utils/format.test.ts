import { describe, expect, it } from 'vitest';
import { buildGoogleMapsUrl, buildTelHref, formatCurrency } from './format';

describe('Wholesale UI formatting & safe deep links', () => {
  it('formats INR currency consistently', () => {
    expect(formatCurrency(2500)).toContain('2,500.00');
    expect(formatCurrency(0)).toContain('0.00');
  });

  it('sanitizes and URL-encodes tel: links', () => {
    expect(buildTelHref('+91 98765-43210')).toBe('tel:%2B919876543210');
    expect(buildTelHref('   ')).toBeNull();
    expect(buildTelHref(null)).toBeNull();
  });

  it('URL-encodes Google Maps navigation queries safely', () => {
    const url = buildGoogleMapsUrl(['Shop #12, Market & Co', 'Pune', '411002']);
    expect(url).toBe(
      'https://www.google.com/maps/search/?api=1&query=Shop%20%2312%2C%20Market%20%26%20Co%2C%20Pune%2C%20411002'
    );
    expect(buildGoogleMapsUrl(['', null])).toBeNull();
  });
});
