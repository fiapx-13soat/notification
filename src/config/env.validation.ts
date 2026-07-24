import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, Min, validateSync } from 'class-validator';

/**
 * Valida as env vars no boot (fail-fast). Sem as obrigatórias o serviço conectaria em
 * banco/broker/SMTP vazio ou chamaria o Core em URL inexistente. As opcionais têm default em
 * configuration.ts; aqui só garantimos o tipo quando presentes.
 */
class EnvironmentVariables {
  @IsNotEmpty()
  @IsString()
  DATABASE_URL!: string;

  @IsNotEmpty()
  @IsString()
  AMQP_URL!: string;

  @IsNotEmpty()
  @IsString()
  SMTP_HOST!: string;

  @IsNotEmpty()
  @IsString()
  CORE_INTERNAL_URL!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT?: number;
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    const detail = errors
      .map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('; ');
    throw new Error(`Configuração inválida — verifique as env vars: ${detail}`);
  }
  return config;
}
