#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0fd0e4e8bff0b579f6738cfa893024976620c49216073c737781dc476af80177/contract';
import startContract from '../../snapshots/0fd0e4e8bff0b579f6738cfa893024976620c49216073c737781dc476af80177/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a27a824b1621727b636da3f3665309ee5addb96735e1129d34ced65076ac45af/contract';
import endContract from '../../snapshots/a27a824b1621727b636da3f3665309ee5addb96735e1129d34ced65076ac45af/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropNotNull({ schema: 'public', table: 'User', column: 'role' }),
      this.dropNotNull({ schema: 'public', table: 'User', column: 'twoFactorEnabled' }),
      this.dropNotNull({ schema: 'public', table: 'twoFactor', column: 'failedVerificationCount' }),
      this.dropNotNull({ schema: 'public', table: 'twoFactor', column: 'verified' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
