import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const CurrentUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user;
    
    // JWT payload uses 'sub' for user ID, map it to 'userId'
    if (user && user.sub) {
      return {
        userId: user.sub,
        username: user.username,
        email: user.email,
      };
    }
    
    return user;
  },
);

