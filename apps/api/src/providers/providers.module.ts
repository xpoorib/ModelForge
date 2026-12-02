import { Module } from '@nestjs/common';
import { ProvidersService } from './providers.service';
import { ProvidersController } from './providers.controller';
import { ProviderClientFactory } from './provider-client.factory';

@Module({
  controllers: [ProvidersController],
  providers: [ProvidersService, ProviderClientFactory],
  exports: [ProvidersService, ProviderClientFactory],
})
export class ProvidersModule {}
