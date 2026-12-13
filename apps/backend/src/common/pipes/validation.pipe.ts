import { ValidationPipe, ValidationError } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';

export class CustomValidationPipe extends ValidationPipe {
  constructor() {
    super({
      whitelist: true,              // Strip properties not in DTO
      forbidNonWhitelisted: true,   // Throw error if non-whitelisted props present
      transform: true,              // Transform types automatically
      transformOptions: {
        enableImplicitConversion: true,
      },
      exceptionFactory: (errors: ValidationError[]) => {
        const formattedErrors = errors.reduce((acc, error) => {
          const constraints = error.constraints || {};
          const messages = Object.values(constraints);
          acc[error.property] = messages;
          return acc;
        }, {} as Record<string, string[]>);

        return new BadRequestException({
          message: 'Validation failed',
          errors: formattedErrors,
        });
      },
    });
  }
}
