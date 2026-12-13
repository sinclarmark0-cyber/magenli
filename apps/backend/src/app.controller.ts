import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  getRoot() {
    return {
      message: 'Magenli API',
      version: '0.0.0',
      apiBase: '/api',
      endpoints: {
        health: '/api/health',
        auth: '/api/auth/me',
      },
    };
  }
}

@Controller()
export class ApiController {
  @Get()
  getApiRoot() {
    return {
      message: 'Magenli API',
      version: '0.0.0',
      endpoints: {
        health: '/api/health',
        auth: '/api/auth/me',
      },
    };
  }

  @Get('health')
  getHealth() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }
}

