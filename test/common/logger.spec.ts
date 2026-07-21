import { maskEmail } from '../../src/common/logger';

describe('maskEmail', () => {
  it('should mask email keeping first char and domain', () => {
    expect(maskEmail('joao@gmail.com')).toBe('j***@gmail.com');
  });

  it('should handle single-char local part', () => {
    expect(maskEmail('a@test.com')).toBe('a***@test.com');
  });

  it('should handle empty local part', () => {
    expect(maskEmail('@test.com')).toBe('***@test.com');
  });

  it('should handle missing domain', () => {
    expect(maskEmail('nodomain')).toBe('***');
  });
});
