import { validateEnv } from '../../src/config/env.validation';

const complete = {
  DATABASE_URL: 'postgres://x',
  AMQP_URL: 'amqp://x',
  SMTP_HOST: 'mailpit',
  CORE_INTERNAL_URL: 'http://core:8080',
};

describe('validateEnv', () => {
  it('passa quando as obrigatórias estão presentes', () => {
    expect(() => validateEnv(complete)).not.toThrow();
  });

  it.each(['DATABASE_URL', 'AMQP_URL', 'SMTP_HOST', 'CORE_INTERNAL_URL'])(
    'falha se %s faltar',
    (missing) => {
      expect(() => validateEnv({ ...complete, [missing]: '' })).toThrow(new RegExp(missing));
    },
  );

  it('rejeita PORT fora de faixa', () => {
    expect(() => validateEnv({ ...complete, PORT: 70000 })).toThrow(/PORT/);
  });
});
