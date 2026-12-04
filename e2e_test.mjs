import { SignJWT } from 'jose';
import { TextEncoder } from 'util';

const secret = new TextEncoder().encode('dev-secret-change-me-123456789012345678901234567890');
const token = await new SignJWT({ farmer: { farmerId: 15, name: 'gireesh', mobile: '6678992650' } })
  .setProtectedHeader({ alg: 'HS256' })
  .sign(secret);
console.log('SESSION_TOKEN=' + token);
