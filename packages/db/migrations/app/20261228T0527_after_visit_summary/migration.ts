#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/843c1d371e04ec6b194715d082fbedb3b5048551d57da0e35ebdec6330892df7/contract';
import endContract from '../../snapshots/843c1d371e04ec6b194715d082fbedb3b5048551d57da0e35ebdec6330892df7/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/930dd196f52452eb7a063dd666f89df27b488cd711795e539a8a529fbecf6afa/contract';
import startContract from '../../snapshots/930dd196f52452eb7a063dd666f89df27b488cd711795e539a8a529fbecf6afa/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'consultations',
        column: col('afterVisitInstructions', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'consultations',
        column: col('followUpDate', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
