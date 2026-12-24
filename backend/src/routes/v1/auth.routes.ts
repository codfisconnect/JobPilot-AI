import { Router } from 'express';
import { AuthController } from '../../controllers/v1/auth.controller.js';
import {
  validateRequest,
  RegisterSchema,
  LoginSchema,
  VerifyOtpSchema,
  RequestOtpSchema,
  GoogleSchema,
  LinkedInSchema
} from '../../middleware/validate.middleware.js';
import { authenticateJwt } from '../../middleware/auth.middleware.js';
import { authRateLimiter, otpRateLimiter } from '../../middleware/rateLimit.middleware.js';

export const authRouter = Router();

// Public Authentication Endpoints
authRouter.post('/register', authRateLimiter, validateRequest({ body: RegisterSchema }), AuthController.register);
authRouter.post('/verify-otp', otpRateLimiter, validateRequest({ body: VerifyOtpSchema }), AuthController.verifyOtp);
authRouter.post('/request-otp', otpRateLimiter, validateRequest({ body: RequestOtpSchema }), AuthController.requestOtp);
authRouter.post('/resend-otp', otpRateLimiter, validateRequest({ body: RequestOtpSchema }), AuthController.resendOtp);
authRouter.post('/login', authRateLimiter, validateRequest({ body: LoginSchema }), AuthController.login);
authRouter.post('/reset-password', otpRateLimiter, validateRequest({ body: VerifyOtpSchema }), AuthController.verifyOtp);
authRouter.post('/refresh', authRateLimiter, AuthController.refresh);
authRouter.post('/google', authRateLimiter, validateRequest({ body: GoogleSchema }), AuthController.googleAuth);
authRouter.post('/linkedin', authRateLimiter, validateRequest({ body: LinkedInSchema }), AuthController.linkedinAuth);

// Authenticated Endpoints
authRouter.post('/logout', authenticateJwt, AuthController.logout);
authRouter.get('/me', authenticateJwt, AuthController.me);
authRouter.post('/extension-token', authRateLimiter, authenticateJwt, AuthController.extensionToken);
