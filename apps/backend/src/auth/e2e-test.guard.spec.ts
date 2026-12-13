import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { E2eTestGuard } from './e2e-test.guard';

describe('E2eTestGuard', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
    delete process.env.E2E_TEST_API_KEY;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  const createContext = (headers: Record<string, string>): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
      }),
    }) as unknown as ExecutionContext;

  it('should allow request with valid x-api-key', () => {
    process.env.E2E_TEST_API_KEY = 'valid-test-key';
    const guard = new E2eTestGuard();

    expect(guard.canActivate(createContext({ 'x-api-key': 'valid-test-key' }))).toBe(true);
  });

  it('should reject request with missing x-api-key', () => {
    process.env.E2E_TEST_API_KEY = 'valid-test-key';
    const guard = new E2eTestGuard();

    expect(() => guard.canActivate(createContext({}))).toThrow(UnauthorizedException);
  });

  it('should reject request with invalid x-api-key', () => {
    process.env.E2E_TEST_API_KEY = 'valid-test-key';
    const guard = new E2eTestGuard();

    expect(() =>
      guard.canActivate(createContext({ 'x-api-key': 'wrong-key' })),
    ).toThrow(UnauthorizedException);
  });

  it('should reject all requests when E2E_TEST_API_KEY is not configured', () => {
    delete process.env.E2E_TEST_API_KEY;
    const guard = new E2eTestGuard();

    expect(() =>
      guard.canActivate(createContext({ 'x-api-key': 'any-key' })),
    ).toThrow(UnauthorizedException);
  });
});
