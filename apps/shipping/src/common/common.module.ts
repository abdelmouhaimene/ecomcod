import { Global, Module } from '@nestjs/common';
import { CredentialsCipher } from './crypto/credentials-cipher.service.js';

@Global()
@Module({
  providers: [CredentialsCipher],
  exports: [CredentialsCipher],
})
export class CommonModule {}
