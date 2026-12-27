#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/930dd196f52452eb7a063dd666f89df27b488cd711795e539a8a529fbecf6afa/contract';
import endContract from '../../snapshots/930dd196f52452eb7a063dd666f89df27b488cd711795e539a8a529fbecf6afa/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a27a824b1621727b636da3f3665309ee5addb96735e1129d34ced65076ac45af/contract';
import startContract from '../../snapshots/a27a824b1621727b636da3f3665309ee5addb96735e1129d34ced65076ac45af/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'notifications',
        column: col('url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
